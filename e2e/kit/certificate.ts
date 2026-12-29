// One certificate for every made-up address. Tests run on https as the live site does, so secure
// cookies, the service worker and the camera behave the same. It is made here, on first use, and
// means nothing to anybody else.
import { execFileSync } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CACHE } from './cache.ts';

export interface Certificate {
  key: string;
  cert: string;
  /** For Chromium's `--ignore-certificate-errors-spki-list`: trust this one key, on any address. */
  fingerprint: string;
}

export function certificate(): Certificate {
  const home = path.join(CACHE, 'certificate');
  if (!fs.existsSync(home)) {
    const part = `${home}.${process.pid}.part`;
    fs.mkdirSync(part, { recursive: true });
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'ec',
        '-pkeyopt',
        'ec_paramgen_curve:prime256v1',
        '-nodes',
        '-days',
        '3650',
        '-subj',
        '/CN=tests',
        '-keyout',
        path.join(part, 'key.pem'),
        '-out',
        path.join(part, 'cert.pem'),
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    try {
      fs.renameSync(part, home);
    } catch (error) {
      // Another test process was first. Its certificate is as good.
      fs.rmSync(part, { recursive: true });
      if (!fs.existsSync(home)) throw error;
    }
  }
  const key = fs.readFileSync(path.join(home, 'key.pem'), 'utf8');
  const cert = fs.readFileSync(path.join(home, 'cert.pem'), 'utf8');
  const bytes = new X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' });
  return { key, cert, fingerprint: createHash('sha256').update(bytes).digest('base64') };
}
