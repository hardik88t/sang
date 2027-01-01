import { createStore } from '@sang/kit';

/** Whether the sheet that makes space on this device is open. A small file: every page has it. */
export const spaceSheet = createStore(false);
