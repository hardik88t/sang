/**
 * A film is kept as files of 8 MB. A file that is whole never changes again, so the service worker can read it while
 * the next one is written. Measured: with one file for the whole film, one read in ten failed during writing.
 */
export const PIECE = 8 * 1024 * 1024;

export const pieceAt = (at: number): number => Math.floor(at / PIECE);
export const pieceStart = (n: number): number => n * PIECE;
export const pieceEnd = (n: number, size: number): number => Math.min((n + 1) * PIECE, size);
