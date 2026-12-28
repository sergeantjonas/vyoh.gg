import { describe, expect, it } from 'vitest';
import { DATA_COLLECTION } from './data-collection.ts';

// Sentry's own rule: a header passes when its name contains an allowed one,
// whatever the capitals in either.
const passes = (header: string) =>
  DATA_COLLECTION.httpHeaders.request.allow.some((name) =>
    header.toLowerCase().includes(name.toLowerCase()),
  );

describe('DATA_COLLECTION', () => {
  it.each([
    'x-forwarded-for',
    'x-real-ip',
    'forwarded',
    'x-original-forwarded-for',
    'cookie',
    'authorization',
  ])('keeps %s out of a report', (header) => {
    expect(passes(header)).toBe(false);
  });

  it('lets through what says which browser asked for what', () => {
    expect(['host', 'user-agent', 'referer', 'accept-language'].every(passes)).toBe(true);
  });
});
