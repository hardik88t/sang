import { t } from '@sang/words';
import { ButtonLink, Empty, Page } from '@/ui';

export const NotFound = () => (
  <Page title={t('Not here')} hero>
    <Empty
      title={t('There’s nothing at this address')}
      action={
        <ButtonLink look="main" href="/">
          {t('Go home')}
        </ButtonLink>
      }
    >
      {t('The link may be cut off, or what it led to was deleted.')}
    </Empty>
  </Page>
);
