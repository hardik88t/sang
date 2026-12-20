// Sang's local settings: `.env` next to this file (git-ignored; see
// .env.example). Values already in the environment win over the file, so a
// script or test can still set any of them for one run. SANG_ENV_FILE points
// at another file, or turns the file off when set to an empty string.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
const file = process.env.SANG_ENV_FILE ?? path.join(HERE, '.env');
if (file && fs.existsSync(file)) process.loadEnvFile(file);
