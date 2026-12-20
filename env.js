// Sang's setup, loaded by Varlock before anything else: .env.schema (the
// committed schema) plus your own values in .env / .env.local (git-ignored).
// Values already in the environment win. Varlock also checks them against the
// schema and keeps @sensitive ones out of the logs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
const cwd = process.cwd();
process.chdir(HERE);                     // Varlock looks for .env.schema in the working folder
try { await import('varlock/auto-load'); } finally { process.chdir(cwd); }
