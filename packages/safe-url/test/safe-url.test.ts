import { describe, expect, it } from 'vitest';
import { checkLink, checkRedirect, isPublicAddress, publicAddresses } from '../src/index.ts';

const why = (link: string) => {
  const r = checkLink(link);
  return r.ok ? 'ok' : r.why;
};

describe('which links Sang opens', () => {
  it.each([
    'https://films.example.com/a%20film.mp4?key=1',
    '  https://films.example.com/x.m3u8  ',
    'https://films.example.com:8443/x.mp4',
    'https://films.example.com:32400/x.mp4',
    'https://xn--bcher-kva.example.com/x.mp4',
    'https://films.example.com./x.mp4',
  ])('takes %s', (link) => expect(why(link)).toBe('ok'));

  it.each([
    ['', 'not_a_link'],
    ['films.example.com/x.mp4', 'not_a_link'],
    ['javascript:alert(1)', 'not_a_link'],
    ['file:///etc/passwd', 'not_a_link'],
    ['data:video/mp4;base64,AAAA', 'not_a_link'],
    ['ftp://films.example.com/x.mp4', 'not_a_link'],
    [`https://films.example.com/${'a'.repeat(5000)}`, 'not_a_link'],
    ['http://films.example.com/x.mp4', 'not_https'],
    ['https://name:word@films.example.com/x.mp4', 'has_login'],
    ['https://name@films.example.com/x.mp4', 'has_login'],
    ['https://films.example.com:22/x.mp4', 'odd_port'],
    ['https://films.example.com:80/x.mp4', 'odd_port'],
  ])('refuses %s: %s', (link, reason) => expect(why(link)).toBe(reason));

  // The same few private places, in every way an address can be written.
  it.each([
    'https://localhost/x',
    'https://LOCALHOST./x',
    'https://a.localhost/x',
    'https://127.0.0.1/x',
    'https://127.1/x',
    'https://2130706433/x',
    'https://0x7f.0.0.1/x',
    'https://0177.0.0.1/x',
    'https://0/x',
    'https://[::1]/x',
    'https://[::ffff:127.0.0.1]/x',
    'https://[fd00::1]/x',
    'https://169.254.169.254/latest/meta-data',
    'https://metadata.google.internal/x',
    'https://router.local/x',
    'https://nas.lan/x',
    'https://nas/x',
    'https://1.0.0.127.in-addr.arpa/x',
    'https://8.8.8.8/x',
    'https://zip.sang.invalid/a/1/x.mp4',
    'https://１２７.0.0.1/x',
  ])('refuses the private %s', (link) => expect(why(link)).toBe('not_public'));

  it('checks where a redirect leads', () => {
    const from = 'https://films.example.com/a/b.mp4';
    expect(checkRedirect(from, '../c.mp4')).toEqual({ ok: true, link: 'https://films.example.com/c.mp4' });
    expect(checkRedirect(from, '//cdn.example.com/c.mp4')).toMatchObject({ ok: true });
    expect(checkRedirect(from, '//127.0.0.1/c.mp4')).toEqual({ ok: false, why: 'not_public' });
    expect(checkRedirect(from, 'http://films.example.com/c.mp4')).toEqual({ ok: false, why: 'not_https' });
    expect(checkRedirect(from, 'https://[')).toEqual({ ok: false, why: 'not_a_link' });
  });

  it('takes this machine only when development says so', () => {
    expect(checkLink('http://127.0.0.1:8123/x.mp4', { local: true }).ok).toBe(true);
    expect(checkLink('file:///etc/passwd', { local: true }).ok).toBe(false);
  });
});

describe('which addresses are public', () => {
  it.each([
    '1.1.1.1',
    '8.8.8.8',
    '100.63.255.255',
    '100.128.0.0',
    '172.15.0.1',
    '172.32.0.1',
    '223.255.255.255',
    '2606:4700:4700::1111',
    '2a00:1450:4001:80b::200e',
    '2003::1',
  ])('%s is', (a) => expect(isPublicAddress(a)).toBe(true));

  it.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.64.0.1',
    '100.127.255.255',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '198.19.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:8.8.8.8',
    '::ffff:10.0.0.1',
    '64:ff9b::a00:1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::1%eth0',
    'ff02::1',
    '2001::1',
    '2001:db8::1',
    '2002:7f00:1::',
    '3fff::1',
    '',
    'example.com',
    '1.2.3',
    '1.2.3.4.5',
    '256.1.1.1',
    '1::2::3',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    '12345::',
  ])('%s is not', (a) => expect(isPublicAddress(a)).toBe(false));

  it('wants every address a name led to', () => {
    expect(publicAddresses(['1.1.1.1', '2606:4700::1'])).toHaveLength(2);
    expect(publicAddresses(['1.1.1.1', '10.0.0.1'])).toBeNull();
    expect(publicAddresses([])).toBeNull();
  });
});
