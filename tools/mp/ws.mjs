// Minimal RFC 6455 WebSocket server (text frames, ping/pong, close, fragmentation) so the MMO runs on stock Node
// with zero npm dependencies. Usage: attachWS(httpServer, '/ws', (sock) => { sock.onmessage = (str) => …; sock.send(str) })
import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MSG = 4 * 1024; // (game messages are < 300 bytes)

export function attachWS(server, path, onConnect) {
  server.on('upgrade', (req, socket) => {
    if (req.url.split('?')[0] !== path || req.headers.upgrade?.toLowerCase() !== 'websocket') return socket.destroy();
    const key = req.headers['sec-websocket-key'];
    if (!key) return socket.destroy();
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    onConnect(new WSock(socket, req));
  });
}

class WSock {
  constructor(socket, req) {
    this.socket = socket; this.ip = req.socket.remoteAddress; this.open = true;
    this.buf = Buffer.alloc(0); this.frag = [];
    this.onmessage = null; this.onclose = null;
    socket.on('data', (d) => { this.buf = Buffer.concat([this.buf, d]); this._parse(); });
    socket.on('close', () => this._closed());
    socket.on('error', () => this._closed());
  }
  _parse() {
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = b[0] & 0x80, op = b[0] & 0x0f, masked = b[1] & 0x80;
      let len = b[1] & 0x7f, off = 2;
      if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
      if (len > MAX_MSG) return this.close();
      if (!masked) return this.close(); // clients must mask
      if (b.length < off + 4 + len) return;
      const mask = b.subarray(off, off + 4), data = Buffer.from(b.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
      this.buf = b.subarray(off + 4 + len);
      if (op === 0x8) return this.close();
      if (op === 0x9) { this._frame(0xa, data); continue; }
      if (op === 0xa) continue;
      if (op === 0x1 || op === 0x2 || op === 0x0) {
        this.frag.push(data); if (this.frag.reduce((n, x) => n + x.length, 0) > MAX_MSG) return this.close();
        if (fin) {
          const msg = Buffer.concat(this.frag).toString('utf8'); this.frag = [];
          try { this.onmessage?.(msg); } catch (e) { console.error('ws handler error:', e); }
        }
      }
    }
  }
  _frame(op, payload) {
    if (!this.open) return;
    const len = payload.length;
    let head;
    if (len < 126) { head = Buffer.alloc(2); head[1] = len; }
    else if (len < 65536) { head = Buffer.alloc(4); head[1] = 126; head.writeUInt16BE(len, 2); }
    else { head = Buffer.alloc(10); head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
    head[0] = 0x80 | op;
    this.socket.write(Buffer.concat([head, payload]));
  }
  send(str) { this._frame(0x1, Buffer.from(str, 'utf8')); }
  close() { if (this.open) { try { this._frame(0x8, Buffer.alloc(0)); } catch {} this.socket.end(); } this._closed(); }
  _closed() { if (!this.open) return; this.open = false; this.socket.destroy(); this.onclose?.(); }
}
