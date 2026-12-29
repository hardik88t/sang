import path from 'node:path';

/** Films and the certificate, made on first use and kept between runs. Not in git. */
export const CACHE = path.join(import.meta.dirname, '..', '.cache');
