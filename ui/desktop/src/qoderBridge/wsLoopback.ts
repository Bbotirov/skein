import crypto from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';

/**
 * S23: a tiny RFC 6455 server-side WebSocket. The extension is the only client (loopback, JSON text frames),
 * so there is no dependency on `ws`: handshake, masking, fragmentation, close/ping are implemented here.
 */

export interface WebSocketLike {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  ping(): void;
  readonly remoteAddress: string | undefined;
  onMessage: ((text: string) => void) | null;
  onClose: ((code: number, reason: string) => void) | null;
  onError: ((err: Error) => void) | null;
}

const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function acceptKey(key: string): string {
  return crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function closePayload(code: number, reason: string): Buffer {
  const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 123);
  const buf = Buffer.alloc(2 + reasonBuf.length);
  buf.writeUInt16BE(code, 0);
  reasonBuf.copy(buf, 2);
  return buf;
}

class LoopbackWebSocket implements WebSocketLike {
  public onMessage: ((text: string) => void) | null = null;
  public onClose: ((code: number, reason: string) => void) | null = null;
  public onError: ((err: Error) => void) | null = null;
  public readonly remoteAddress: string | undefined;
  private buffer: Buffer = Buffer.alloc(0);
  private fragments: Buffer[] = [];
  private fragmentOpcode = 0;
  private closed = false;

  constructor(private readonly socket: Duplex, req: IncomingMessage) {
    this.remoteAddress = req.socket.remoteAddress;
    socket.on('data', (chunk: Buffer) => this.onData(chunk));
    socket.on('error', (err) => {
      if (!this.closed) this.onError?.(err);
      this.finish(1006, 'socket error');
    });
    socket.on('close', () => this.finish(1006, 'socket closed'));
  }

  public send(text: string): void {
    if (this.closed || this.socket.writableEnded) return;
    this.socket.write(encodeFrame(0x1, Buffer.from(text, 'utf8')));
  }

  public ping(): void {
    if (this.closed || this.socket.writableEnded) return;
    this.socket.write(encodeFrame(0x9, Buffer.alloc(0)));
  }

  public close(code = 1000, reason = ''): void {
    if (this.closed || this.socket.writableEnded) return;
    this.socket.write(encodeFrame(0x8, closePayload(code, reason)));
    this.finish(code, reason);
    this.socket.end();
  }

  private finish(code: number, reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.(code, reason);
  }

  private onData(chunk: Buffer): void {
    if (this.closed) return;
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const first = this.buffer[0];
      const second = this.buffer[1];
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (this.buffer.length < 4) return;
        length = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (this.buffer.length < 10) return;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(MAX_MESSAGE_BYTES)) {
          this.close(1009, 'message too large');
          return;
        }
        length = Number(big);
        offset = 10;
      }
      if (!masked) {
        this.close(1002, 'client frames must be masked');
        return;
      }
      if (length > MAX_MESSAGE_BYTES) {
        this.close(1009, 'message too large');
        return;
      }
      if (this.buffer.length < offset + 4 + length) return;
      const mask = this.buffer.subarray(offset, offset + 4);
      offset += 4;
      const payload = Buffer.alloc(length);
      for (let i = 0; i < length; i += 1) payload[i] = this.buffer[offset + i] ^ mask[i % 4];
      this.buffer = this.buffer.subarray(offset + length);
      this.handleFrame(fin, opcode, payload);
    }
  }

  private handleFrame(fin: boolean, opcode: number, payload: Buffer): void {
    if (opcode === 0x8) {
      // Echo the close frame, then end.
      if (!this.socket.writableEnded) this.socket.write(encodeFrame(0x8, payload.subarray(0, 125)));
      this.finish(1000, 'client closed');
      this.socket.end();
      return;
    }
    if (opcode === 0x9) {
      if (!this.socket.writableEnded) this.socket.write(encodeFrame(0xa, payload));
      return;
    }
    if (opcode === 0xa) return;
    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        if (opcode === 0x1) this.onMessage?.(payload.toString('utf8'));
        return;
      }
      this.fragmentOpcode = opcode;
      this.fragments = [payload];
      return;
    }
    if (opcode === 0x0) {
      this.fragments.push(payload);
      const total = this.fragments.reduce((n, b) => n + b.length, 0);
      if (total > MAX_MESSAGE_BYTES) {
        this.close(1009, 'message too large');
        return;
      }
      if (fin) {
        const complete = Buffer.concat(this.fragments);
        const original = this.fragmentOpcode;
        this.fragments = [];
        this.fragmentOpcode = 0;
        if (original === 0x1) this.onMessage?.(complete.toString('utf8'));
      }
    }
  }
}

export class LoopbackWebSocketServer {
  private readonly attached = new WeakSet<Server>();

  public attach(
    server: Server,
    onConnection: (ws: WebSocketLike, req: IncomingMessage) => void,
    validate?: (req: IncomingMessage) => boolean,
  ): void {
    if (this.attached.has(server)) return;
    this.attached.add(server);
    server.on('upgrade', (req, socket, head) => {
      if (head?.length) socket.unshift(head);
      if (validate && !validate(req)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        socket.destroy();
        return;
      }
      this.handleUpgrade(req, socket, onConnection);
    });
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex, onConnection: (ws: WebSocketLike, req: IncomingMessage) => void): void {
    const key = String(req.headers['sec-websocket-key'] ?? '');
    const upgrade = String(req.headers.upgrade ?? '').toLowerCase();
    if (!key || upgrade !== 'websocket' || req.headers['sec-websocket-version'] !== '13') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${acceptKey(key)}`,
        '\r\n',
      ].join('\r\n'),
    );
    onConnection(new LoopbackWebSocket(socket, req), req);
  }
}
