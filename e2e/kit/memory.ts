// The browser tidies its memory (garbage collection) whenever it likes: also between any two steps of ours.
import type { Page } from '@playwright/test';

/** Until `work` is done, this page's worker tidies as often as it can. */
export async function whileTidying(page: Page, work: () => Promise<void>): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const worker = new Promise<string>((resolve) => {
    cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
      if (targetInfo.type === 'worker') resolve(sessionId);
    });
  });
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false });
  const sessionId = await worker;
  let answered = () => {};
  cdp.on('Target.receivedMessageFromTarget', () => answered());
  let isOver = false;
  const tidying = (async () => {
    for (let id = 1; !isOver; id++) {
      const done = new Promise<void>((resolve) => {
        answered = resolve;
      });
      const message = JSON.stringify({ id, method: 'HeapProfiler.collectGarbage' });
      await cdp.send('Target.sendMessageToTarget', { sessionId, message });
      await done;
    }
  })();
  try {
    await work();
  } finally {
    isOver = true;
  }
  await tidying;
  await cdp.detach();
}
