import type { Server } from 'node:net';

// The ports above 1023 that fetch and browsers refuse to open (WHATWG "bad port" list).
// Windows can be set to hand out dynamic ports from 1024, which puts them all in reach.
const FETCH_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6679, 6697, 10080,
]);

/** Listens on a free 127.0.0.1 port that fetch and WebSocket clients are able to reach. */
export function listenOnLoopback(server: Server, onListening: () => void): void {
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    if (address && typeof address === 'object' && FETCH_BLOCKED_PORTS.has(address.port)) {
      server.close(() => listenOnLoopback(server, onListening));
      return;
    }
    onListening();
  });
}
