import express from 'express'
import http from 'node:http'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { WebSocketServer, WebSocket } from 'ws'

type Device = 'desktop' | 'mobile' | 'tablet'
interface Client { id: string; name: string; device: Device; room: string; ws: WebSocket }

const ADJ = ['Blue', 'Swift', 'Quiet', 'Amber', 'Brave', 'Lucky', 'Misty', 'Rapid', 'Sunny', 'Bold']
const ANI = ['Fox', 'Eagle', 'Otter', 'Panda', 'Lynx', 'Heron', 'Koala', 'Gecko', 'Wolf', 'Crane']
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

const app = express()
app.get('/health', (_req, res) => res.json({ ok: true }))
const server = http.createServer(app)
const wss = new WebSocketServer({ server, path: '/ws' })
const rooms = new Map<string, Map<string, Client>>()

const detect = (ua = ''): Device =>
  /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ? 'tablet' : /Mobi|iPhone|Android/i.test(ua) ? 'mobile' : 'desktop'

const lanIPs = () =>
  Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address)

const send = (ws: WebSocket, msg: unknown) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify(msg))
const info = (c: Client) => ({ id: c.id, name: c.name, device: c.device })

wss.on('connection', (ws, req) => {
  const url = new URL(req.url ?? '/', 'http://x')
  const fwd = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0].trim()
  const ip = (fwd || req.socket.remoteAddress || 'local').replace('::ffff:', '')
  const requested = (url.searchParams.get('room') ?? '').trim().toUpperCase().slice(0, 12)
  const room = requested || `NET-${ip}`
  const client: Client = { id: randomUUID(), name: `${pick(ADJ)} ${pick(ANI)}`, device: detect(req.headers['user-agent']), room, ws }

  const members = rooms.get(room) ?? new Map<string, Client>()
  rooms.set(room, members)
  send(ws, { type: 'welcome', self: info(client), room, auto: !requested, lanIPs: lanIPs(), peers: [...members.values()].map(info) })
  members.forEach((m) => send(m.ws, { type: 'peer-joined', peer: info(client) }))
  members.set(client.id, client)

  ws.on('message', (raw) => {
    let m: any
    try { m = JSON.parse(raw.toString()) } catch { return }
    if (m.type === 'signal' && typeof m.to === 'string') {
      const target = members.get(m.to)
      if (target) send(target.ws, { type: 'signal', from: client.id, data: m.data })
    }
  })
  ws.on('close', () => {
    members.delete(client.id)
    members.forEach((m) => send(m.ws, { type: 'peer-left', id: client.id }))
    if (!members.size) rooms.delete(room)
  })
})

const PORT = Number(process.env.PORT ?? 3001)
server.listen(PORT, () => console.log(`[peerdrop] signaling on :${PORT} (relay only, no file storage)`))
