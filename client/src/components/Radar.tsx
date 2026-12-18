import { useRef, useState } from 'react'
import { Monitor, Smartphone, Tablet, Radio } from 'lucide-react'
import type { Peer, Session } from '../webrtc/peer'

const Icon = ({ d }: { d: Peer['device'] }) => (d === 'mobile' ? <Smartphone size={22} /> : d === 'tablet' ? <Tablet size={22} /> : <Monitor size={22} />)

interface Props { session: Session; peers: Peer[]; onFiles: (id: string, f: File[]) => void; onText: (p: Peer) => void }

export default function Radar({ session, peers, onFiles, onText }: Props) {
  const [over, setOver] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const target = useRef<string>('')
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[560px]">
      {[100, 70, 40].map((s) => (
        <div key={s} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-ink/15" style={{ width: `${s}%`, height: `${s}%` }} />
      ))}
      <div className="sweep absolute inset-0 rounded-full" style={{ background: 'conic-gradient(from 0deg, rgba(14,124,102,.18), transparent 25%)' }} />
      <div className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ink text-paper"><Radio size={22} /></div>
        <span className="text-sm font-semibold">{session.self.name}</span>
        <span className="text-xs text-ink/60">You</span>
      </div>
      {peers.map((p, i) => {
        const a = (i / Math.max(peers.length, 1)) * Math.PI * 2 - Math.PI / 2
        const r = i % 2 ? 31 : 40
        return (
          <button
            key={p.id}
            style={{ left: `${50 + Math.cos(a) * r}%`, top: `${50 + Math.sin(a) * r}%` }}
            className={`absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-2xl p-2 outline-none transition focus-visible:ring-2 focus-visible:ring-moss ${over === p.id ? 'bg-amber/30' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setOver(p.id) }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); setOver(null); onFiles(p.id, [...e.dataTransfer.files]) }}
            onClick={() => { target.current = p.id; input.current?.click() }}
            onContextMenu={(e) => { e.preventDefault(); onText(p) }}
            aria-label={`Send to ${p.name}`}
          >
            <span className={`flex h-14 w-14 items-center justify-center rounded-full border-2 bg-white ${over === p.id ? 'border-amber' : 'border-moss'}`}><Icon d={p.device} /></span>
            <span className="text-sm font-semibold">{p.name}</span>
            <span role="button" tabIndex={-1} className="text-xs text-moss underline" onClick={(e) => { e.stopPropagation(); onText(p) }}>Send text</span>
          </button>
        )
      })}
      <input ref={input} type="file" multiple hidden onChange={(e) => { onFiles(target.current, [...(e.target.files ?? [])]); e.target.value = '' }} />
      {!peers.length && <p className="absolute inset-x-0 bottom-6 text-center text-sm text-ink/60">Open PeerDrop on another device in this room to see it here.</p>}
    </div>
  )
}
