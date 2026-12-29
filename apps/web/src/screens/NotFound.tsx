import { ButtonLink, Empty, Page } from '@/ui';

export const NotFound = () => (
  <Page title="Not here" hero>
    <Empty
      title="There’s nothing at this address"
      action={
        <ButtonLink look="main" href="/">
          Go home
        </ButtonLink>
      }
    >
      The link may be cut off, or what it led to was deleted.
    </Empty>
  </Page>
);
