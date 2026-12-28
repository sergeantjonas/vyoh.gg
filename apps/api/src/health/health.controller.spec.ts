import type { Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseCheck } from './database-check.service';
import { HealthController } from './health.controller';

afterEach(() => vi.unstubAllEnvs());

async function ask(databaseAnswers: boolean) {
  const res = { status: vi.fn() };
  const database = { answers: async () => databaseAnswers };
  const controller = new HealthController(database as unknown as DatabaseCheck);
  return { res, body: await controller.check(res as unknown as Response) };
}

describe('HealthController', () => {
  it('says which build answers', async () => {
    vi.stubEnv('BUILD_COMMIT', 'abc1234');
    vi.stubEnv('DEPLOY_NUMBER', '7');
    const { body, res } = await ask(true);
    expect(body).toEqual({ status: 'ok', commit: 'abc1234', deployNumber: 7 });
    expect(res.status).not.toHaveBeenCalled();
  });

  it('answers 503 without a database', async () => {
    const { body, res } = await ask(false);
    expect(body).toMatchObject({ status: 'the database does not answer' });
    expect(res.status).toHaveBeenCalledWith(503);
  });
});
