import { Button, Sheet } from '@/ui';
import { ReactionsSetup } from './ReactionsSetup.tsx';
import { resetReactions } from './settings.ts';

/** Setting up your reactions without leaving the film: from the room's menu, or a right-click on any of them. */
export const ReactionsSheet = ({ open, onClose }: { open: boolean; onClose: () => void }) => (
  <Sheet
    open={open}
    onClose={onClose}
    title="My reactions"
    note="The bar over the film and the row in the chat. Only on this device."
    actions={
      <Button look="quiet" onClick={resetReactions}>
        Reset
      </Button>
    }
  >
    <ReactionsSetup />
  </Sheet>
);
