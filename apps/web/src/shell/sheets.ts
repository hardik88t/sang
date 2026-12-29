import { createContext, use } from 'react';

/** What any page may open over itself. The shell draws them, so there is one of each. */
export interface Sheets {
  newRoom: () => void;
  add: () => void;
  search: () => void;
}
const none = () => {};
export const SheetsContext = createContext<Sheets>({ newRoom: none, add: none, search: none });
export const useSheets = (): Sheets => use(SheetsContext);
