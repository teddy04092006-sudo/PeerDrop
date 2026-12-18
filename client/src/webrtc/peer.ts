export type DeviceKind = 'desktop' | 'mobile' | 'tablet'
export interface Peer { id: string; name: string; device: DeviceKind }
export type Status = 'pending' | 'active' | 'done' | 'rejected' | 'error'
export interface Transfer {
  id: number; peerId: string; dir: 'send' | 'recv'; name: string; size: number
  done: number; speed: number; eta: number; status: Status; verified?: boolean; url?: string; sha?: string
}
export interface TextMsg { key: string; peerId: string; dir: 'send' | 'recv'; text: string; at: number }
export interface Session { self: Peer; room: string; auto: boolean; lanIPs: string[] }

const CHUNK = 64 * 1024
const HIGH = 4 * 1024 * 1024
const LOW = 1024 * 1024
const ICE: RTCConfiguration = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }

export async function sha256(buf: ArrayBuffer): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', buf))
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('')
}

interface Conn {
  pc: RTCPeerConnection; dc?: RTCDataChannel; ready: Promise<RTCDataChannel>
  pending: RTCIceCandidateInit[]; queue: Promise<void>
}
interface Out { file: File; sha: string; t0: number }
interface In { chunks: ArrayBuffer[]; got: number; t0: number; sha: string; last: number }

export class PeerManager {
  ws!: WebSocket
  session?: Session
  peers = new Map<string, Peer>()
  transfers = new Map<number, Transfer>()
  texts: TextMsg[] = []
  onChange: () => void = () => {}
  private conns = new Map<string, Conn>()
  private outs = new Map<number, Out>()
  private ins = new Map<number, In>()
  private lastEmit = 0

  connect(room: string) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    this.ws = new WebSocket(`${proto}://${location.host}/ws${room ? `?room=${encodeURIComponent(room)}` : ''}`)
    this.ws.onmessage = (e) => this.onServer(JSON.parse(e.data))
    this.ws.onclose = () => { this.session = undefined; this.emit(true) }
  }
  close() { this.ws?.close(); this.conns.forEach((c) => c.pc.close()); this.conns.clear() }

  private emit(force = false) {
    const now = performance.now()
    if (force || now - this.lastEmit > 100) { this.lastEmit = now; this.onChange() }
  }
  private signal(to: string, data: unknown) { this.ws.send(JSON.stringify({ type: 'signal', to, data })) }

  private onServer(m: any) {
    if (m.type === 'welcome') {
      this.session = { self: m.self, room: m.room, auto: m.auto, lanIPs: m.lanIPs }
      this.peers = new Map(m.peers.map((p: Peer) => [p.id, p]))
    } else if (m.type === 'peer-joined') this.peers.set(m.peer.id, m.peer)
    else if (m.type === 'peer-left') { this.peers.delete(m.id); this.conns.get(m.id)?.pc.close(); this.conns.delete(m.id) }
    else if (m.type === 'signal') this.onSignal(m.from, m.data)
    this.emit(true)
  }

  private create(peerId: string, initiator: boolean): Conn {
    const pc = new RTCPeerConnection(ICE)
    let resolve!: (d: RTCDataChannel) => void
    const ready = new Promise<RTCDataChannel>((r) => (resolve = r))
    const conn: Conn = { pc, ready, pending: [], queue: Promise.resolve() }
    const setup = (dc: RTCDataChannel) => {
      dc.binaryType = 'arraybuffer'
      dc.bufferedAmountLowThreshold = LOW
      conn.dc = dc
      dc.onopen = () => resolve(dc)
      dc.onmessage = (e) => this.onData(peerId, e.data)
    }
    pc.onicecandidate = (e) => e.candidate && this.signal(peerId, { ice: e.candidate })
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) this.conns.delete(peerId)
    }
    if (initiator) {
      setup(pc.createDataChannel('peerdrop'))
      pc.onnegotiationneeded = async () => {
        await pc.setLocalDescription()
        this.signal(peerId, { sdp: pc.localDescription })
      }
    } else pc.ondatachannel = (e) => setup(e.channel)
    this.conns.set(peerId, conn)
    return conn
  }

  private onSignal(from: string, data: any) {
    const me = this.session!.self.id
    if (data.want) { if (!this.conns.has(from) && me < from) this.create(from, true); return }
    const conn = this.conns.get(from) ?? this.create(from, false)
    conn.queue = conn.queue.then(async () => {
      const pc = conn.pc
      if (data.sdp) {
        await pc.setRemoteDescription(data.sdp)
        for (const c of conn.pending.splice(0)) await pc.addIceCandidate(c)
        if (data.sdp.type === 'offer') {
          await pc.setLocalDescription()
          this.signal(from, { sdp: pc.localDescription })
        }
      } else if (data.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.ice).catch(() => {})
        else conn.pending.push(data.ice)
      }
    }).catch(console.error)
  }

  private ensure(peerId: string): Promise<RTCDataChannel> {
    let c = this.conns.get(peerId)
    if (!c) {
      if (this.session!.self.id < peerId) c = this.create(peerId, true)
      else { c = this.create(peerId, false); this.signal(peerId, { want: true }) }
    }
    return c.ready
  }
  private ctl(dc: RTCDataChannel, msg: object) { dc.send(JSON.stringify(msg)) }

  async sendText(peerId: string, text: string) {
    const dc = await this.ensure(peerId)
    this.ctl(dc, { t: 'text', text })
    this.texts.push({ key: crypto.randomUUID(), peerId, dir: 'send', text, at: Date.now() })
    this.emit(true)
  }

  async sendFile(peerId: string, file: File) {
    const id = crypto.getRandomValues(new Uint32Array(1))[0]
    const tr: Transfer = { id, peerId, dir: 'send', name: file.name, size: file.size, done: 0, speed: 0, eta: 0, status: 'pending' }
    this.transfers.set(id, tr); this.emit(true)
    try {
      const sha = await sha256(await file.arrayBuffer())
      const dc = await this.ensure(peerId)
      this.outs.set(id, { file, sha, t0: 0 })
      tr.sha = sha
      this.ctl(dc, { t: 'offer', id, name: file.name, size: file.size, mime: file.type, sha })
    } catch (e) { tr.status = 'error'; this.emit(true) }
  }

  private async stream(peerId: string, id: number) {
    const out = this.outs.get(id)!, tr = this.transfers.get(id)!
    const dc = await this.ensure(peerId)
    out.t0 = performance.now(); tr.status = 'active'
    try {
      for (let off = 0; off < out.file.size; off += CHUNK) {
        if (dc.bufferedAmount > HIGH) {
          await new Promise<void>((r) => { dc.onbufferedamountlow = () => { dc.onbufferedamountlow = null; r() } })
        }
        const body = await out.file.slice(off, off + CHUNK).arrayBuffer()
        const frame = new Uint8Array(4 + body.byteLength)
        new DataView(frame.buffer).setUint32(0, id)
        frame.set(new Uint8Array(body), 4)
        dc.send(frame)
        tr.done = Math.min(off + CHUNK, out.file.size)
        this.progress(tr, out.t0)
      }
      this.ctl(dc, { t: 'end', id })
      tr.status = 'done'; tr.verified = true; tr.done = tr.size
    } catch { tr.status = 'error' }
    this.emit(true)
  }

  private progress(tr: Transfer, t0: number) {
    const sec = (performance.now() - t0) / 1000
    tr.speed = sec > 0 ? tr.done / sec : 0
    tr.eta = tr.speed > 0 ? (tr.size - tr.done) / tr.speed : 0
    this.emit()
  }

  async respond(id: number, accept: boolean) {
    const tr = this.transfers.get(id)!
    const dc = await this.ensure(tr.peerId)
    this.ctl(dc, { t: accept ? 'accept' : 'reject', id })
    if (accept) {
      tr.status = 'active'
      this.ins.set(id, { chunks: [], got: 0, t0: performance.now(), sha: tr.sha!, last: 0 })
    } else tr.status = 'rejected'
    this.emit(true)
  }

  private async onData(peerId: string, data: string | ArrayBuffer) {
    if (typeof data !== 'string') {
      const id = new DataView(data).getUint32(0)
      const rx = this.ins.get(id), tr = this.transfers.get(id)
      if (!rx || !tr) return
      rx.chunks.push(data.slice(4)); rx.got += data.byteLength - 4
      tr.done = rx.got; this.progress(tr, rx.t0)
      return
    }
    const m = JSON.parse(data)
    if (m.t === 'text') {
      this.texts.push({ key: crypto.randomUUID(), peerId, dir: 'recv', text: m.text, at: Date.now() })
    } else if (m.t === 'offer') {
      this.transfers.set(m.id, { id: m.id, peerId, dir: 'recv', name: m.name, size: m.size, done: 0, speed: 0, eta: 0, status: 'pending', sha: m.sha })
    } else if (m.t === 'accept') this.stream(peerId, m.id)
    else if (m.t === 'reject') { const t = this.transfers.get(m.id); if (t) t.status = 'rejected' }
    else if (m.t === 'end') {
      const rx = this.ins.get(m.id), tr = this.transfers.get(m.id)
      if (rx && tr) {
        const blob = new Blob(rx.chunks)
        tr.verified = (await sha256(await blob.arrayBuffer())) === rx.sha
        tr.status = tr.verified ? 'done' : 'error'
        tr.url = URL.createObjectURL(blob); tr.done = tr.size
        this.ins.delete(m.id)
      }
    }
    this.emit(true)
  }
}

export const fmtBytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
export const fmtEta = (s: number) => (s < 1 ? '<1s' : s < 60 ? `${Math.round(s)}s` : `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`)
