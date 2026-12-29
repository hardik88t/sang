import { DoorClosed } from 'lucide-react';
import { Button, ButtonLink, Empty, Page } from '@/ui';

export type Ending = 'left' | 'elsewhere' | 'removed' | 'signedOut' | 'gone' | 'full' | 'private';

const WORDS: Record<Ending, { title: string; text: string; again?: string }> = {
  left: { title: 'You left the room', text: 'It goes on without you.', again: 'Go back in' },
  elsewhere: {
    title: 'You opened this room somewhere else',
    text: 'The film goes on in the other window.',
    again: 'Watch here instead',
  },
  removed: { title: 'You were sent out of this room', text: 'Ask whoever made it to let you back in.' },
  signedOut: { title: 'You are signed out', text: 'Sign in to go back to the room.', again: 'Sign in' },
  gone: { title: 'This room is gone', text: 'Whoever made it deleted it, or it closed after everyone left.' },
  full: { title: 'This room is full', text: 'Try again when somebody has left.', again: 'Try again' },
  private: { title: 'This room is private', text: 'Ask whoever made it to add you.', again: 'Try again' },
};

/** Why there is no room here any more, and what can be done about it. */
export function RoomEnded({ why, onAgain }: { why: Ending; onAgain: () => void }) {
  const { title, text, again } = WORDS[why];
  return (
    <main>
      <Page title="The room" hero>
        <Empty
          icon={DoorClosed}
          title={title}
          action={
            <div className="flex flex-wrap justify-center gap-3">
              {again && (
                <Button look="main" onClick={onAgain}>
                  {again}
                </Button>
              )}
              <ButtonLink look={again ? 'plain' : 'main'} href="/">
                Home
              </ButtonLink>
            </div>
          }
        >
          {text}
        </Empty>
      </Page>
    </main>
  );
}
