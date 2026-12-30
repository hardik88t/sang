import './theme.css';
import { speak } from '@sang/words';

// `?lang=gu`: the words come first, since the made-up things say some of them as well.
document.documentElement.lang = new URLSearchParams(location.search).get('lang') ?? 'en';
speak(document.documentElement.lang)
  .then(() => import('./App.tsx'))
  .then(({ draw }) => draw());
