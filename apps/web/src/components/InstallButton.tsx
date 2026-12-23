import { useEffect, useState } from 'react';
import { MonitorDown } from 'lucide-react';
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

// Running as the installed app? Its display mode is standalone, but turns to
// fullscreen while a film plays fullscreen (so a check made then saw a browser
// tab), and a Trusted Web Activity opens from an android-app:// referrer. Once
// seen installed, this tab stays so.
const INSTALLED_MODES = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
function isRunningInstalled(): boolean {
  try {
    if (sessionStorage.getItem('sang-installed') === '1') return true;
  } catch {
    /* storage off */
  }
  const on =
    INSTALLED_MODES.some((m) => window.matchMedia(`(display-mode: ${m})`).matches && (m !== 'fullscreen' || !document.fullscreenElement)) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://');
  if (on) {
    try {
      sessionStorage.setItem('sang-installed', '1');
    } catch {
      /* storage off */
    }
  }
  return on;
}

export function InstallButton({ asRow = false }: { asRow?: boolean }) {
  const [promptEv, setPromptEv] = useState<BeforeInstallPromptEvent | null>(() => window.__sangInstall || null);
  const [standalone, setStandalone] = useState(isRunningInstalled);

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
      toast.info('In Safari, tap Share → Add to Home Screen to install Sang.');
    } else {
      toast.info('Tap your browser menu (⋮) → Add to home screen to install Sang.');
    }
  };

  if (asRow) {
    return (
      <button
        type="button"
        onClick={handleInstall}
        className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-[var(--hover)] cursor-pointer"
      >
        <MonitorDown className="h-5 w-5 shrink-0" />
        <span className="min-w-0 flex-1">
          <b className="block text-[15px] font-medium">Install Sang</b>
          <small className="block text-xs text-muted-foreground">As an app on this device, with its own icon</small>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleInstall}
      className="sang-icon-btn"
      title="Install Sang as an app"
      aria-label="Install Sang"
    >
      <MonitorDown className="h-5 w-5" />
    </button>
  );
}
