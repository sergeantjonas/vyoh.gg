// @vitest-environment node

import * as Sentry from '@sentry/node';
import { notFound, redirect } from '@tanstack/react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startInstance } from './start';

vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

// What Start itself calls for each request, with a `next` that fails.
async function failWith(error: unknown) {
  const options = await startInstance?.getOptions();
  const server = options?.requestMiddleware?.[0]?.options.server as unknown as (context: {
    next: () => Promise<never>;
    pathname: string;
    request: Request;
  }) => Promise<unknown>;
  const request = new Request('https://vyoh.gg/steam?token=LIVE');
  return server({ next: () => Promise.reject(error), pathname: '/steam', request });
}

it("keeps Start's check on who calls a server function, which a list of our own replaces", async () => {
  const options = await startInstance?.getOptions();
  expect(options?.requestMiddleware).toHaveLength(2);
});

describe('a page that fails on the server', () => {
  beforeEach(() => vi.clearAllMocks());

  it('is reported, and still answered by Start', async () => {
    const error = new Error('no page');
    await expect(failWith(error)).rejects.toBe(error);
    expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(error, {
      tags: { route: 'GET /steam' },
    });
  });

  it.each([
    ['a redirect', redirect({ to: '/' })],
    ['a "not found"', notFound()],
    ['a response', new Response(null, { status: 403 })],
  ])('does not report %s', async (_, answer) => {
    await expect(failWith(answer)).rejects.toBe(answer);
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
