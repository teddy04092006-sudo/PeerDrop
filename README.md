# PeerDrop

**EN** — Browser-to-browser file transfer and text/clipboard sync over WebRTC. The server only relays signaling; files never touch it.
**VI** — Truyền file và đồng bộ text trực tiếp giữa các trình duyệt qua WebRTC. Server chỉ chuyển tiếp bản tin signaling, file không đi qua server.

## Quick start / Chạy nhanh
```bash
npm install && npm run dev
```
Open http://localhost:5173. Use **Pair with QR** to join from a phone. / Mở http://localhost:5173, dùng **Pair with QR** để ghép điện thoại.

Notes: browsers allow `crypto.subtle` and clipboard only on HTTPS or localhost. For phones on LAN, serve the client over HTTPS (e.g. `vite --https` with a local cert) so SHA-256 verification works.
Lưu ý: `crypto.subtle` chỉ hoạt động trên HTTPS hoặc localhost; khi dùng điện thoại qua LAN hãy chạy client bằng HTTPS.

## How the handshake works / Cơ chế bắt tay
1. Each client opens `/ws?room=CODE`. Without a code, clients sharing a public IP land in the same room. / Không có mã phòng thì các thiết bị cùng IP công khai vào chung phòng.
2. The server assigns a friendly name and device type, and lists the room's peers. / Server gán tên và loại thiết bị.
3. The peer with the smaller id creates the `RTCDataChannel` and the SDP offer; the other answers. ICE candidates are relayed as `signal` messages. / Thiết bị có id nhỏ hơn tạo offer, bên kia trả answer.
4. Once the channel opens (STUN: `stun.l.google.com:19302`), all data flows P2P. / Kênh mở xong, dữ liệu đi trực tiếp P2P.

```mermaid
sequenceDiagram
  participant A as Sender
  participant S as Signaling server
  participant B as Receiver
  A->>S: join room
  B->>S: join room
  S-->>A: peer-joined(B)
  A->>S: signal(offer) to B
  S->>B: signal(offer)
  B->>S: signal(answer)
  S->>A: signal(answer)
  A-->>B: ICE candidates (relayed)
  Note over A,B: DataChannel open, server no longer involved
```

## Chunked transfer / Truyền theo chunk
```mermaid
flowchart LR
  F[File] --> H[SHA-256 of file]
  H --> O[offer: name, size, sha]
  O --> C{Receiver accepts?}
  C -- no --> X[Declined]
  C -- yes --> S[Slice 64 KB chunks]
  S --> BP{bufferedAmount > 4 MB?}
  BP -- yes --> W[Wait for bufferedamountlow] --> S
  BP -- no --> D[dc.send chunk]
  D --> S
  D --> E[end message]
  E --> V[Receiver hashes Blob and compares SHA-256]
  V --> OK[Verified, Save file]
```

## Limits / Giới hạn
Hashing reads the whole file into memory on both sides, so very large files (multi-GB) may exhaust tab memory. Streaming hashing and File System Access API writes are the next step.
