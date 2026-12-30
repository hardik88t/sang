// This person in the call, as the page draws them.
export interface Switches {
  mic: boolean;
  cam: boolean;
}

export interface Self extends Switches {
  inCall: boolean;
  /** Joining, or opening the mic or the camera. */
  busy: boolean;
  /** Who in the call turned it off, until its owner turns it on again. */
  micOffBy: string | null;
  camOffBy: string | null;
  /** Holding their own circle to talk while muted, and live. */
  talking: boolean;
  /** Not hearing the call, on this device only. */
  deaf: boolean;
  /** Said once, in words for the person. Empty: nothing went wrong. */
  error: string;
  video: MediaStream | null;
}

export const NOBODY_IN: Self = {
  inCall: false,
  busy: false,
  mic: false,
  cam: false,
  micOffBy: null,
  camOffBy: null,
  talking: false,
  deaf: false,
  error: '',
  video: null,
};
