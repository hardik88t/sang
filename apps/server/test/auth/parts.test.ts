import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { noCookie, readCookie, sessionCookie } from '../../src/auth/cookie.ts';
import { deviceName } from '../../src/auth/device.ts';
import { nameProblem, passwordProblem } from '../../src/auth/names.ts';
import { COST, checkPassword, hashPassword, isOldHash } from '../../src/auth/password.ts';
import { hashWord, isWord, newWord, sameWord } from '../../src/auth/words.ts';

describe('a new name', () => {
  it.each(['ana', 'a1', '0x', 'a.b-c_d', 'a'.repeat(24)])('may be %s', (name) => expect(nameProblem(name)).toBeNull());
  it.each(['..', '--', '.ana', '_ana', 'a'.repeat(25), 'sang', 'admin', 'system'])('may not be %s', (name) =>
    expect(nameProblem(name)).not.toBeNull(),
  );
});

describe('a new password', () => {
  it.each(['short', 'x'.repeat(201), 'Password1', 'aaaaaaaaaa', 'ana.banana'])('may not be %s', (password) =>
    expect(passwordProblem(password, 'ana.banana')).not.toBeNull(),
  );
  it.each(['correct horse', 'पासवर्ड है यह'])('may be %s', (password) =>
    expect(passwordProblem(password, 'ana.banana')).toBeNull(),
  );
});

describe('password hashes', () => {
  const cheap = COST.log2N;
  beforeAll(() => {
    COST.log2N = 14;
  });
  afterAll(() => {
    COST.log2N = cheap;
  });

  it('are right for the password only, and never the same twice', async () => {
    const [a, b] = await Promise.all([hashPassword('correct horse'), hashPassword('correct horse')]);
    expect(a).not.toBe(b);
    expect(await checkPassword('correct horse', a)).toBe(true);
    expect(await checkPassword('correct horsf', a)).toBe(false);
    expect(await checkPassword('', a)).toBe(false);
  });
  it('are plain scrypt: this one was made by Python', async () => {
    expect(await checkPassword('correct horse', MADE_BY_PYTHON)).toBe(true);
  });
  it('take an accent typed either way', async () => {
    expect(await checkPassword('cafe\u0301 noir', await hashPassword('caf\u00e9 noir'))).toBe(true);
  });
  it('may be of the Sang before this one, which took a password as it was typed', async () => {
    expect(await checkPassword('correct horse', FROM_BEFORE)).toBe(true);
    expect(await checkPassword('correct horsf', FROM_BEFORE)).toBe(false);
    expect(await checkPassword('cafe\u0301 noir', WITH_ACCENT_BEFORE)).toBe(true);
    expect(isOldHash(FROM_BEFORE)).toBe(true);
  });
  it('say no when there is no account, or the hash cannot be read', async () => {
    for (const stored of [null, '', '-', 'pbkdf2$1$x']) expect(await checkPassword('anything', stored)).toBe(false);
    expect(await checkPassword('', '')).toBe(false);
  });
  it('know when they are too cheap', async () => {
    expect(isOldHash(await hashPassword('correct horse'))).toBe(false);
    expect(isOldHash('scrypt$13$8$5$AAAA$AAAA')).toBe(true);
    expect(isOldHash('something else')).toBe(true);
  });
});

describe('secret words', () => {
  it('are long, random and stored as something else', async () => {
    const word = newWord();
    expect(isWord(word)).toBe(true);
    expect(newWord()).not.toBe(word);
    expect(await hashWord(word)).toMatch(/^[0-9a-f]{64}$/);
    expect(await sameWord(word, word)).toBe(true);
    expect(await sameWord(word, newWord())).toBe(false);
  });
  it.each(['', 'x', 'A'.repeat(32), `${'a'.repeat(32)}\n`, 'a'.repeat(31), 'a'.repeat(33)])('%j is none', (word) =>
    expect(isWord(word)).toBe(false),
  );
});

describe('the cookie', () => {
  const read = (url: string, cookie: string) => readCookie(new Request(url, { headers: { cookie } }));

  it('can only be set by this very site', () => {
    const set = sessionCookie(new URL('https://sang.test/'), 'word');
    expect(set).toMatch(/^__Host-sang=word; Path=\/; /);
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax']) expect(set.split('; ')).toContain(part);
    expect(set).not.toMatch(/Domain/i);
    expect(noCookie(new URL('https://sang.test/'))).toContain('Max-Age=0');
  });
  it('is read by its exact name', () => {
    expect(read('https://sang.test/', 'a=1; __Host-sang=word; b=2')).toBe('word');
    expect(read('https://sang.test/', 'sang=planted; x__Host-sang=no')).toBeNull();
    expect(read('https://sang.test/', '__Host-sang=')).toBeNull();
    expect(read('http://localhost:5173/', 'sang=word')).toBe('word');
    // Plain http outside the house never counts as development.
    expect(read('http://sang.test/', 'sang=planted')).toBeNull();
  });
});

describe('device names', () => {
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0';
  const phone = 'Mozilla/5.0 (Linux; Android 16; Phone) AppleWebKit/537.36 Version/4.0 Chrome/140.0 Mobile';
  it.each([
    [`${windows} Safari/537.36`, 'Chrome on Windows'],
    [`${windows} Safari/537.36 Edg/140.0`, 'Edge on Windows'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1', 'Safari on iPhone'],
    [`${phone} Safari/537.36 SangApp/12`, 'Sang app on Android'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Firefox on Linux'],
    ['curl/8', 'Unknown device'],
    [null, 'Unknown device'],
  ])('%s', (agent, name) => expect(deviceName(agent)).toBe(name));
});

const MADE_BY_PYTHON = 'scrypt$14$8$5$c29tZSBzYWx0IDE2IGJ5MQ$KvFR_uvkVRXudUs5FtM6HQHJP3uGz-eu-2zYfBagIHI';
// Made by Python as well: 'correct horse', and 'cafe\u0301 noir' with its accent apart.
const FROM_BEFORE = 'pbkdf2$100000$AAECAwQFBgcICQoLDA0ODw$V_LC8HOXSNUWQZsGKohGZjI8WD6krhZVBKgfe1PGKgk';
const WITH_ACCENT_BEFORE = 'pbkdf2$100000$AAECAwQFBgcICQoLDA0ODw$4a_p7tF_uAs35eRC8ild0yjf6J2_uF_py8ORLUxLeg0';
