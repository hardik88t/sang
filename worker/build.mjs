// Gets the hosted Sang ready for wrangler: copies Sang's page (public/, plus
// the libraries in vendor.js) into worker/.assets, and writes worker/wrangler.jsonc from
// wrangler.example.jsonc and Sang's .env (SANG_WORKER_DOMAIN, SANG_D1_ID, and
// SANG_R2_BUCKET for copies of films), so the domain and Cloudflare ids never
// sit in the repository.
import '../env.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { VENDOR, vendorFile } from '../vendor.js';
import { configFor } from './config.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const assets = path.join(HERE, '.assets');
const webDist = path.join(HERE, '..', 'apps', 'web', 'dist');
fs.rmSync(assets, { recursive: true, force: true });
if (fs.existsSync(path.join(webDist, 'index.html'))) {
  fs.cpSync(webDist, assets, { recursive: true });
} else {
  fs.cpSync(path.join(HERE, '..', 'public'), assets, { recursive: true });
}
for (const name of Object.keys(VENDOR)) {
  fs.mkdirSync(path.dirname(path.join(assets, 'vendor', name)), { recursive: true });
  fs.writeFileSync(path.join(assets, 'vendor', name), vendorFile(name));
}

const domain = process.env.SANG_WORKER_DOMAIN;
const d1 = process.env.SANG_D1_ID;
const out = path.join(HERE, 'wrangler.jsonc');
if (domain && d1) {
  const text = fs.readFileSync(path.join(HERE, 'wrangler.example.jsonc'), 'utf8').replace(/^\/\/.*\n/gm, '');
  const config = configFor(JSON.parse(text), { domain, d1, bucket: process.env.SANG_R2_BUCKET, copiesGb: process.env.SANG_COPIES_GB, converterImage: process.env.SANG_CONVERTER_IMAGE });
  fs.writeFileSync(out, `// Written by worker/build.mjs from Sang's .env. Git-ignored.\n${JSON.stringify(config, null, 2)}\n`);
  console.log(`Ready: ${domain}`);
} else if (!fs.existsSync(out)) {
  console.error('Set SANG_WORKER_DOMAIN and SANG_D1_ID in .env (or write worker/wrangler.jsonc yourself).');
  process.exit(1);
}
