import { describe, expect, it } from 'vitest';
import { pageServerDsn, WEB_SENTRY_DSN } from './sentry-dsn.ts';

const LIVE = { NODE_ENV: 'production', BUILD_COMMIT: 'abc1234' };

describe('pageServerDsn', () => {
  it('lets the live version report', () => {
    expect(pageServerDsn(LIVE)).toBe(WEB_SENTRY_DSN);
    expect(pageServerDsn({ NODE_ENV: 'production', COMMIT: 'abc1234' })).toBe(WEB_SENTRY_DSN);
  });

  it.each([
    ['on the laptop', { NODE_ENV: 'development', BUILD_COMMIT: 'abc1234' }],
    ['from an image that nobody deployed', { NODE_ENV: 'production', BUILD_COMMIT: '' }],
    ['in a check of a new version', { ...LIVE, DEPLOY_CHECK: 'true' }],
    ['with made-up secrets', { ...LIVE, EXAMPLE_SECRETS: '1' }],
  ])('is off %s', (_, env) => {
    expect(pageServerDsn(env)).toBeUndefined();
  });

  it('takes a variable first, also an empty one', () => {
    const standIn = 'http://a@localhost/1';
    expect(pageServerDsn({ SENTRY_DSN: standIn })).toBe(standIn);
    expect(pageServerDsn({ ...LIVE, SENTRY_DSN: '' })).toBe('');
  });
});
