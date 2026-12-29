// The list of films on this device. The service worker reads it too.
import type { Row, RowStore } from '@sang/device-films';
import type { KnownFilm } from '../wire.ts';

const FILMS = 'films';
export type FilmRow = Row<KnownFilm>;

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let opening: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  if (opening) return opening;
  const request = indexedDB.open('sang-films', 1);
  request.onupgradeneeded = () => request.result.createObjectStore(FILMS, { keyPath: 'id' });
  opening = answer(request);
  opening.then(
    (db) => {
      const forget = () => {
        opening = null;
      };
      // Cleared by the person or the browser: the next one opens it anew.
      db.onclose = forget;
      db.onversionchange = () => {
        db.close();
        forget();
      };
    },
    () => {
      opening = null;
    },
  );
  return opening;
}

async function use<T>(mode: IDBTransactionMode, work: (films: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  // Relaxed: it needn't be on the disk before the next film byte is.
  const transaction = (await database()).transaction(FILMS, mode, { durability: 'relaxed' });
  return answer(work(transaction.objectStore(FILMS)));
}

export const rows: RowStore<KnownFilm> = {
  all: () => use('readonly', (films) => films.getAll() as IDBRequest<FilmRow[]>),
  put: async (row) => void (await use('readwrite', (films) => films.put(row))),
  remove: async (id) => void (await use('readwrite', (films) => films.delete(id))),
};
