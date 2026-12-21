import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

declare global {
  interface Window {
    __sangInstall?: BeforeInstallPromptEvent | null;
  }
}

export function InstallButton() {
  const [promptEv, setPromptEv] = useState<BeforeInstallPromptEvent | null>(() => window.__sangInstall || null);
  const [standalone, setStandalone] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
  );

  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);
  const isTailnet = /\.ts\.net$/i.test(location.hostname);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      window.__sangInstall = e as BeforeInstallPromptEvent;
      setPromptEv(e as BeforeInstallPromptEvent);
    };
    const onSang = () => setPromptEv(window.__sangInstall || null);
    const onInstalled = () => {
      window.__sangInstall = null;
      setPromptEv(null);
      setStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('sang-install', onSang);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('sang-install', onSang);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (standalone || (!promptEv && !isIos && !isAndroid)) return null;

  const handleInstall = async () => {
    if (promptEv && !(isAndroid && isTailnet)) {
      const p = promptEv;
      window.__sangInstall = null;
      setPromptEv(null);
      await p.prompt();
      await p.userChoice.catch(() => {});
      return;
    }
    if (isIos) {
      toast.info('Tap Share → Add to Home Screen in Safari to install Sang.');
    } else {
      toast.info('Tap Chrome ⋮ menu → Add to home screen → Create shortcut.');
    }
  };

  return (
    <Button variant="secondary" size="sm" onClick={handleInstall} aria-label="Install Sang">
      <Download className="h-3.5 w-3.5" />
      <span className="hidden sm:inline">Install</span>
    </Button>
  );
}
