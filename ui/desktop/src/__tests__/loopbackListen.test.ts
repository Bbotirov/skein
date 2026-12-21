// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listenOnLoopback } from '../loopbackListen';

const servers: http.Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

function createServer(): http.Server {
  const server = http.createServer((_req, res) => res.end('ok'));
  servers.push(server);
  return server;
}

describe('listenOnLoopback', () => {
  it('asks for another port when it is given one that fetch refuses', async () => {
    const server = createServer();
    const listen = vi.spyOn(server, 'listen');
    vi.spyOn(server, 'address').mockReturnValueOnce({
      port: 6000,
      family: 'IPv4',
      address: '127.0.0.1',
    });

    await new Promise<void>((resolve) => listenOnLoopback(server, resolve));

    expect(listen).toHaveBeenCalledTimes(2);
    const { port, address } = server.address() as AddressInfo;
    expect(address).toBe('127.0.0.1');
    const response = await fetch(`http://127.0.0.1:${port}/`);
    expect(await response.text()).toBe('ok');
  });

  it('keeps the first port when it is usable', async () => {
    const server = createServer();
    const listen = vi.spyOn(server, 'listen');
    vi.spyOn(server, 'address').mockReturnValue({ port: 8123, family: 'IPv4', address: '127.0.0.1' });
    await new Promise<void>((resolve) => listenOnLoopback(server, resolve));
    expect(listen).toHaveBeenCalledTimes(1);
  });
});
