// @vitest-environment node
//
// Node, not happy-dom: the adapter builds a `Request` with `duplex: "half"` over
// a Node stream, which only the runtime's own fetch primitives accept.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo, Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Sentry from '@sentry/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createNodeServer, type FetchHandler } from './node-adapter.ts';

vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

const ASSET_BODY = 'export const marker = 1;\n';

/** Echoes back what the SSR handler was actually handed, so misses are visible. */
const ssrHandler: FetchHandler = async (request) => {
  const { pathname } = new URL(request.url);
  if (pathname === '/boom') throw new Error('handler exploded');
  if (pathname === '/cookies') {
    const headers = new Headers();
    headers.append('set-cookie', 'a=1; Path=/');
    headers.append('set-cookie', 'b=2; Path=/');
    return new Response('ok', { headers });
  }
  const body = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text();
  return new Response(JSON.stringify({ url: request.url, method: request.method, body }), {
    headers: { 'content-type': 'application/json' },
  });
};

interface Reply {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

let clientDir: string;
let server: Server;
let port: number;

/**
 * A raw client rather than `fetch`, for two reasons: `fetch` normalises `..`
 * out of a path before it reaches the wire, which would quietly defeat every
 * traversal case below, and the suite's global setup blocks network calls
 * through the global.
 */
function send(
  path: string,
  init: { method?: string; body?: string; headers?: Record<string, string> } = {},
): Promise<Reply> {
  return new Promise((settle, fail) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: init.method ?? 'GET',
        headers: init.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          settle({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', fail);
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}

/** What a browser says when it loads a script for a page. */
const AS_A_PAGE = { 'sec-fetch-dest': 'script' };

beforeAll(async () => {
  clientDir = await mkdtemp(join(tmpdir(), 'vyoh-client-'));
  await mkdir(join(clientDir, 'assets'));
  await mkdir(join(clientDir, '.vite'));
  await writeFile(join(clientDir, 'assets', 'app-abc123.js'), ASSET_BODY);
  await writeFile(join(clientDir, 'robots.txt'), 'User-agent: *\n');
  await writeFile(join(clientDir, '.vite', 'manifest.json'), '{"secret":"chunk graph"}');

  vi.stubEnv('BUILD_COMMIT', 'abc1234');
  server = createNodeServer({ fetch: ssrHandler, clientDir });
  vi.unstubAllEnvs();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  await rm(clientDir, { recursive: true });
});

describe('/health', () => {
  it('says which build answers, without asking the page renderer', async () => {
    const res = await send('/health');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(res.body)).toEqual({
      status: 'ok',
      commit: 'abc1234',
      deployNumber: null,
    });
  });
});

describe('static files', () => {
  it('serves a hashed asset as immutable', async () => {
    const res = await send('/assets/app-abc123.js', { headers: AS_A_PAGE });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(res.headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect(res.headers['content-length']).toBe(String(Buffer.byteLength(ASSET_BODY)));
    expect(res.body).toBe(ASSET_BODY);
  });

  it('caches an unhashed public file for an hour, not a year', async () => {
    const res = await send('/robots.txt');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=3600');
    expect(res.body).toBe('User-agent: *\n');
  });

  it('answers HEAD with the headers and no body', async () => {
    const res = await send('/assets/app-abc123.js', { method: 'HEAD', headers: AS_A_PAGE });
    expect(res.status).toBe(200);
    expect(res.headers['content-length']).toBe(String(Buffer.byteLength(ASSET_BODY)));
    expect(res.body).toBe('');
  });
});

describe('the line that names a source map', () => {
  it('goes to Sentry and not to a page', async () => {
    const path = '/assets/app-abc123.js';
    const fetched = await send(path);
    expect(fetched.body).toBe(`${ASSET_BODY}\n//# sourceMappingURL=app-abc123.js.map\n`);
    expect(fetched.headers['content-length']).toBe(String(Buffer.byteLength(fetched.body)));
    const loaded = await send(path, { headers: AS_A_PAGE });
    expect(loaded.body).toBe(ASSET_BODY);
    expect(loaded.headers['content-length']).toBe(String(Buffer.byteLength(ASSET_BODY)));
  });
});

describe('paths that must not reach the filesystem', () => {
  it("does not serve Vite's build manifest", async () => {
    const res = await send('/.vite/manifest.json');
    // Falls through to the app, which renders its own 404 route.
    expect(res.body).not.toContain('chunk graph');
    expect(res.body).toContain('/.vite/manifest.json');
  });

  it.each(['/../package.json', '/%2e%2e/package.json', '/assets/../../package.json'])(
    'does not traverse out of the client directory via %s',
    async (path) => {
      const res = await send(path);
      expect(res.body).not.toContain('packageManager');
      expect(res.body).not.toContain('pnpm');
    },
  );
});

describe('SSR fallthrough', () => {
  it('hands the document path to the handler', async () => {
    const res = await send('/lol/ahri');
    expect(JSON.parse(res.body).url).toContain('/lol/ahri');
  });

  it('hands a missing asset to the handler rather than answering 404 itself', async () => {
    const res = await send('/assets/never-built.js');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).url).toContain('/assets/never-built.js');
  });

  it('forwards a request body', async () => {
    const res = await send('/api/thing', { method: 'POST', body: 'payload' });
    expect(JSON.parse(res.body)).toMatchObject({ method: 'POST', body: 'payload' });
  });

  it('builds the request URL from X-Forwarded-Proto', async () => {
    const res = await send('/', { headers: { 'x-forwarded-proto': 'https' } });
    expect(JSON.parse(res.body).url.startsWith('https://')).toBe(true);
  });

  it('keeps repeated Set-Cookie headers separate', async () => {
    const res = await send('/cookies');
    expect(res.headers['set-cookie']).toEqual(['a=1; Path=/', 'b=2; Path=/']);
  });

  it.each([
    ['the address //', '//', {}],
    ['a broken Host', '/', { host: 'a b' }],
    ['an address with a user name', '//user:word@other.host/x', {}],
  ])('answers 400 to %s, and reports nothing', async (_, path, headers) => {
    vi.mocked(Sentry.captureException).mockClear();
    const res = await send(path, { headers });
    expect(res.status).toBe(400);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('answers 500 when the handler throws', async () => {
    const res = await send('/boom');
    expect(res.status).toBe(500);
    expect(res.body).toBe('Internal Server Error');
  });

  it('reports the failure, tagged with the pathname rather than the raw url', async () => {
    vi.mocked(Sentry.captureException).mockClear();
    await send('/boom?token=LIVE');
    expect(Sentry.captureException).toHaveBeenCalledOnce();
    expect(vi.mocked(Sentry.captureException).mock.calls[0]?.[1]).toMatchObject({
      tags: { route: 'GET /boom' },
      extra: { elapsedMs: expect.any(Number) },
    });
  });
});
