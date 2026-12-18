import { Check, Copy, Download, ShieldCheck, X } from 'lucide-react'
import { fmtBytes, fmtEta, type Peer, type TextMsg, type Transfer } from '../webrtc/peer'

interface Props {
  transfers: Transfer[]; texts: TextMsg[]; peers: Map<string, Peer>
  onRespond: (id: number, ok: boolean) => void
}

export default function History({ transfers, texts, peers, onRespond }: Props) {
  const who = (id: string) => peers.get(id)?.name ?? 'Device offline'
  if (!transfers.length && !texts.length) return <p className="text-sm text-ink/60">Files and text you send or receive show up here.</p>
  return (
    <ul className="space-y-3">
      {texts.slice().reverse().map((t) => (
        <li key={t.key} className="rounded-xl bg-white p-3">
          <div className="mb-1 text-xs text-ink/60">{t.dir === 'send' ? 'To' : 'From'} {who(t.peerId)}</div>
          <div className="flex items-start gap-2">
            <p className="min-w-0 flex-1 break-words text-sm">{/^https?:\/\//.test(t.text) ? <a className="text-moss underline" href={t.text} target="_blank" rel="noreferrer">{t.text}</a> : t.text}</p>
            <button className="rounded-lg p-1.5 hover:bg-mist" onClick={() => navigator.clipboard.writeText(t.text)} aria-label="Copy text"><Copy size={16} /></button>
          </div>
        </li>
      ))}
      {transfers.slice().reverse().map((t) => {
        const pct = t.size ? Math.round((t.done / t.size) * 100) : 0
        return (
          <li key={t.id} className="rounded-xl bg-white p-3">
            <div className="flex justify-between gap-2 text-sm">
              <span className="truncate font-semibold">{t.name}</span><span className="shrink-0 text-ink/60">{fmtBytes(t.size)}</span>
            </div>
            <div className="mb-2 text-xs text-ink/60">{t.dir === 'send' ? 'To' : 'From'} {who(t.peerId)}</div>
            {t.status === 'pending' && t.dir === 'recv' && (
              <div className="flex items-center gap-2">
                <span className="flex-1 text-sm">Accept this file?</span>
                <button className="flex items-center gap-1 rounded-lg bg-moss px-3 py-1.5 text-sm text-white" onClick={() => onRespond(t.id, true)}><Check size={14} />Accept</button>
                <button className="flex items-center gap-1 rounded-lg bg-mist px-3 py-1.5 text-sm" onClick={() => onRespond(t.id, false)}><X size={14} />Decline</button>
              </div>
            )}
            {t.status === 'pending' && t.dir === 'send' && <p className="text-sm text-ink/60">Waiting for the other device to accept…</p>}
            {t.status === 'active' && (
              <>
                <div className="h-2 overflow-hidden rounded-full bg-mist"><div className="h-full bg-moss transition-[width]" style={{ width: `${pct}%` }} /></div>
                <div className="mt-1 flex justify-between text-xs text-ink/60"><span>{pct}% · {(t.speed / 1e6).toFixed(2)} MB/s</span><span>{fmtEta(t.eta)} left</span></div>
              </>
            )}
            {t.status === 'done' && (
              <div className="flex items-center gap-3 text-sm">
                {t.verified && <span className="flex items-center gap-1 text-moss"><ShieldCheck size={16} />Verified (SHA-256)</span>}
                {t.dir === 'recv' && t.url && <a className="ml-auto flex items-center gap-1 rounded-lg bg-ink px-3 py-1.5 text-paper" href={t.url} download={t.name}><Download size={14} />Save file</a>}
                {t.dir === 'send' && <span className="text-ink/60">Sent</span>}
              </div>
            )}
            {t.status === 'rejected' && <p className="text-sm text-ink/60">Declined</p>}
            {t.status === 'error' && <p className="text-sm text-red-700">Transfer failed or checksum mismatch. Send it again.</p>}
          </li>
        )
      })}
    </ul>
  )
}
