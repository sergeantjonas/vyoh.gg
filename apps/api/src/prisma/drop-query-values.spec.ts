import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { afterEach, expect, it, vi } from 'vitest';
import { dropQueryValues } from './drop-query-values';

afterEach(() => vi.unstubAllEnvs());

// A real error, so that an update of Prisma that words it differently shows here.
it('keeps what is wrong with a call, and none of its values', async () => {
  // Outside production the message quotes the source around the call instead.
  vi.stubEnv('NODE_ENV', 'production');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: '' }) });
  const { message } = await prisma.session
    .findUnique({ where: { tokenHash: 5 as never, id: 'a value' } })
    .then(
      () => new Error('accepted'),
      (error: Error) => error,
    );
  expect(message).toContain('a value');

  const event = dropQueryValues({
    type: undefined,
    exception: { values: [{ value: message }] },
  });

  expect(event.exception?.values?.[0]?.value?.trim()).toBe(
    'Invalid `prisma.session.findUnique()` invocation:\n\n{…}\n\nArgument `tokenHash`: Invalid value provided. Expected String, provided Int.',
  );
});
