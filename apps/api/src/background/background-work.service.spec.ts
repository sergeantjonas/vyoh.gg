import type { DiscoveryService } from '@nestjs/core';
import * as Sentry from '@sentry/nestjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundWork, mayStartWork } from './background-work.service';

vi.mock('@sentry/nestjs', () => ({ captureException: vi.fn() }));

// `platform verify` sets it for every test.
beforeEach(() => vi.stubEnv('EXAMPLE_SECRETS', ''));
afterEach(() => vi.unstubAllEnvs());

function start(...instances: unknown[]) {
  const providers = instances.map((instance) => ({ instance, name: 'Some' }));
  const discovery = { getProviders: () => providers };
  new BackgroundWork(discovery as unknown as DiscoveryService).start();
}

describe('BackgroundWork', () => {
  it('starts the work of every service that has some', () => {
    const service = { onListening: vi.fn() };
    start(service, null, 'a value', {});
    expect(service.onListening).toHaveBeenCalledOnce();
  });

  it('reports work that fails, and still starts the rest', async () => {
    const error = new Error('no table');
    const service = { onListening: vi.fn() };
    start({ onListening: () => Promise.reject(error) }, service);
    await vi.waitFor(() =>
      expect(Sentry.captureException).toHaveBeenCalledWith(error, expect.anything()),
    );
    expect(service.onListening).toHaveBeenCalledOnce();
  });

  it('starts nothing in a check', () => {
    vi.stubEnv('DEPLOY_CHECK', 'true');
    const service = { onListening: vi.fn() };
    start(service);
    expect(service.onListening).not.toHaveBeenCalled();
  });
});

describe('mayStartWork', () => {
  it('is false in a check of a version, and with made-up secrets', () => {
    expect(mayStartWork({})).toBe(true);
    expect(mayStartWork({ DEPLOY_CHECK: '', EXAMPLE_SECRETS: 'false' })).toBe(true);
    expect(mayStartWork({ DEPLOY_CHECK: 'true' })).toBe(false);
    expect(mayStartWork({ EXAMPLE_SECRETS: 'true' })).toBe(false);
  });
});
