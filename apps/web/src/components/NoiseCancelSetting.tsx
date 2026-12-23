// How noise is taken out of your mic during a call (lib/call.ts), in Settings
// and in the player's settings.
import { AudioLines } from 'lucide-react';
import { SegmentedControl } from '@/components/ui/primitives';
import { usePrefs, type NoiseCancel } from '@/lib/prefs';

const WHAT: Record<NoiseCancel, string> = {
  clear: 'Sang takes the noise out of your mic itself and keeps your voice at an even level.',
  standard: 'Your browser takes the noise out. On Android, that makes the film sound like a phone call while your mic is on.',
  original: 'Nothing is taken out: people hear your voice and the room as they are.',
};

export function NoiseCancelSetting() {
  const [prefs, setPref] = usePrefs();
  const own = prefs.headphones || prefs.avoidBluetoothMic;
  return (
    <div>
      <div className="flex items-center gap-4">
        <span className="hidden w-[24px] shrink-0 place-items-center sm:grid"><AudioLines className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-medium leading-5">Noise cancelling</div>
        </div>
      </div>
      <SegmentedControl<NoiseCancel>
        className="mt-2"
        value={prefs.noiseCancel}
        onChange={(v) => setPref('noiseCancel', v)}
        options={[{ value: 'clear', label: 'Clear Voice' }, { value: 'standard', label: 'Standard' }, { value: 'original', label: 'Original Sound' }]}
      />
      <p className="mt-2 text-[13px] leading-[18px] text-muted-foreground">
        {WHAT[prefs.noiseCancel]}
        {prefs.noiseCancel !== 'standard' && (own
          ? ' With headphones on, the film should stay crisp while you talk.'
          : ' To keep the film crisp while you talk, use headphones and turn on Wired headphones mode, or Keep Bluetooth stereo.')}
      </p>
    </div>
  );
}
