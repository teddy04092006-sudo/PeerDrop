import { useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { QrCode, Send, X } from 'lucide-react'
import Radar from './components/Radar'
import History from './components/History'
import { PeerManager, type Peer } from './webrtc/peer'

export default function App() {
  const mgr = useRef<PeerManager>()
  const [, force] = useState(0)
  const [qr, setQr] = useState(false)
  const [textTo, setTextTo] = useState<Peer | null>(null)
  const [draft, setDraft] = useState('')
  const [joinCode, setJoinCode] = useState('')

  useEffect(() => {
    const m = new PeerManager()
    m.onChange = () => force((n) => n + 1)
    m.connect(new URLSearchParams(location.search).get('room') ?? '')
    mgr.current = m
    return () => m.close()
  }, [])

  const m = mgr.current
  const session = m?.session
  const link = useMemo(() => {
    if (!session) return ''
    const local = ['localhost', '127.0.0.1'].includes(location.hostname)
    const host = local && session.lanIPs[0] ? `${session.lanIPs[0]}:${location.port}` : location.host
    return `${location.protocol}//${host}/?room=${encodeURIComponent(session.room)}`
  }, [session])

  const go = (code: string) => { location.href = `/?room=${encodeURIComponent(code.trim().toUpperCase())}` }
  const newRoom = () => go(Math.random().toString(36).slice(2, 8))

  return (
    <main className="mx-auto grid max-w-6xl gap-8 p-5 lg:grid-cols-[1fr_380px]">
      <section>
        <header className="mb-4 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-extrabold tracking-tight">PeerDrop</h1>
          <span className="rounded-full bg-mist px-3 py-1 text-xs">{session ? (session.auto ? 'Same network' : `Room ${session.room}`) : 'Connecting…'}</span>
          <div className="ml-auto flex gap-2">
            <button className="flex items-center gap-1.5 rounded-lg bg-ink px-3 py-2 text-sm text-paper" onClick={() => setQr(true)} disabled={!session}><QrCode size={16} />Pair with QR</button>
            <button className="rounded-lg bg-mist px-3 py-2 text-sm" onClick={newRoom}>New room</button>
          </div>
        </header>
        {session && m ? (
          <Radar
            session={session}
            peers={[...m.peers.values()]}
            onFiles={(id, files) => files.forEach((f) => m.sendFile(id, f))}
            onText={setTextTo}
          />
        ) : <p className="py-24 text-center text-ink/60">Connecting to the signaling server…</p>}
        <form className="mx-auto mt-4 flex max-w-xs gap-2" onSubmit={(e) => { e.preventDefault(); if (joinCode.trim()) go(joinCode) }}>
          <input className="min-w-0 flex-1 rounded-lg border border-ink/20 bg-white px-3 py-2 text-sm" placeholder="Room code" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} maxLength={12} />
          <button className="rounded-lg bg-moss px-3 py-2 text-sm text-white">Join room</button>
        </form>
      </section>

      <aside className="rounded-2xl bg-mist/60 p-4">
        <h2 className="mb-3 font-semibold">Transfers</h2>
        {m && <History transfers={[...m.transfers.values()]} texts={m.texts} peers={m.peers} onRespond={(id, ok) => m.respond(id, ok)} />}
      </aside>

      {qr && session && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-ink/50 p-4" onClick={() => setQr(false)}>
          <div className="relative rounded-2xl bg-white p-6 text-center" onClick={(e) => e.stopPropagation()}>
            <button className="absolute right-3 top-3" onClick={() => setQr(false)} aria-label="Close"><X size={18} /></button>
            <QRCodeSVG value={link} size={220} />
            <p className="mt-3 text-sm">Scan with your phone to join room <b>{session.room}</b></p>
            <p className="mt-1 max-w-[240px] break-all text-xs text-ink/60">{link}</p>
          </div>
        </div>
      )}

      {textTo && m && (
        <div className="fixed inset-0 z-10 flex items-center justify-center bg-ink/50 p-4" onClick={() => setTextTo(null)}>
          <form className="w-full max-w-sm rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => { e.preventDefault(); if (draft.trim()) { m.sendText(textTo.id, draft.trim()); setDraft(''); setTextTo(null) } }}>
            <h3 className="mb-2 font-semibold">Send text to {textTo.name}</h3>
            <textarea autoFocus className="h-28 w-full rounded-lg border border-ink/20 p-2 text-sm" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Paste text or a link" />
            <button className="mt-3 flex items-center gap-1.5 rounded-lg bg-moss px-4 py-2 text-sm text-white"><Send size={14} />Send</button>
          </form>
        </div>
      )}
    </main>
  )
}
