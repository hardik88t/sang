import { type ErrorComponentProps, useRouter } from '@tanstack/react-router';
import { RefreshCw } from 'lucide-react';
import { ApiError } from '@/app/api.ts';
import { Button, Empty, Page } from '@/ui';
import { NotFound } from './NotFound.tsx';

/** A page that couldn't be shown. An outage says so: it never looks like an empty page. */
export function Trouble({ error, reset }: ErrorComponentProps) {
  const router = useRouter();
  if (error instanceof ApiError && error.code === 'gone') return <NotFound />;
  const again = () => {
    reset();
    void router.invalidate();
  };
  return (
    <Page title="This page couldn’t be shown" hero>
      <Empty
        icon={RefreshCw}
        title="This page couldn’t be shown"
        action={
          <Button look="main" onClick={again}>
            Try again
          </Button>
        }
      >
        {error instanceof ApiError ? error.message : 'Something went wrong in Sang.'}
      </Empty>
    </Page>
  );
}
