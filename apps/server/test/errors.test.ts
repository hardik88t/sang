import { env } from 'cloudflare:workers';
import { ERROR_STATUS } from '@sang/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { database } from '../src/core/db.ts';
import { errorResponse, forLog, Refused } from '../src/core/errors.ts';
import { users } from '../src/db/schema/index.ts';
import { reset } from './helpers.ts';

afterEach(() => reset());

describe('what goes wrong', () => {
  it('is told to the person when they can do something about it', async () => {
    const answer = errorResponse(new Refused('slow_down', 'Wait a bit', { wait: 12.3 }), 'GET /x');
    expect([answer.status, answer.headers.get('retry-after')]).toEqual([ERROR_STATUS.slow_down, '13']);
    expect(await answer.json()).toEqual({ error: { code: 'slow_down', text: 'Wait a bit', wait: 12.3 } });
  });

  it('is logged without the values of a failed query', async () => {
    const db = database(env);
    const row = { username: 'ana', passHash: 'a very secret hash', createdAt: 1 };
    await db.insert(users).values(row);
    const failed = await db
      .insert(users)
      .values(row)
      .catch((error: unknown) => error);
    const line = forLog(failed);
    expect(line).toContain('UNIQUE constraint failed: users.username');
    expect(line).not.toContain('secret hash');

    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const answer = errorResponse(failed, 'POST /x');
    expect(answer.status).toBe(500);
    expect(await answer.text()).not.toContain('users');
    expect(JSON.stringify(logged.mock.calls)).not.toContain('secret hash');
    logged.mockRestore();
  });
});
