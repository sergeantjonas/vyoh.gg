import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { getGlobalDispatcher } from 'undici';
import { expect, it, vi } from 'vitest';
import './upstream-http';

// Node and the package only share this setting as long as both know the same
// place for it. A newer Node could pass over it without a word.
it("node's own fetch uses the agent that is set here", async () => {
  const server = createServer((_request, answer) => answer.end('ok')).listen(0);
  await once(server, 'listening');
  const dispatch = vi.spyOn(getGlobalDispatcher(), 'dispatch');
  try {
    const { port } = server.address() as AddressInfo;
    await expect(fetch(`http://127.0.0.1:${port}/`).then((answer) => answer.text())).resolves.toBe(
      'ok',
    );
    expect(dispatch).toHaveBeenCalledOnce();
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
