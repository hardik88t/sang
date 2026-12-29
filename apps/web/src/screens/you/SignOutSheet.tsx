import { Button, bytes, count, Sheet } from '@/ui';

/** Films stay on the device for when they sign in again. On someone else's device they may not want that. */
export function SignOutSheet({
  open,
  films,
  onClose,
  onSignOut,
}: {
  open: boolean;
  films: { videos: number; bytes: number };
  onClose: () => void;
  onSignOut: (deleteThem: boolean) => void;
}) {
  const what = count(films.videos, 'video');
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Sign out?"
      actions={
        <>
          <Button look="danger" onClick={() => onSignOut(true)}>
            Sign out and delete them
          </Button>
          <Button look="main" onClick={() => onSignOut(false)}>
            Sign out
          </Button>
        </>
      }
    >
      Your films on this device stay here ({what}, {bytes(films.bytes)}). Nobody else sees them, and they’re back when
      you sign in here again. If this isn’t your device, delete them.
    </Sheet>
  );
}
