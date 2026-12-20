// A YouTube video that looks, to the rest of the page, like a <video>:
// currentTime, duration, paused, playbackRate, play(), pause() and the usual
// events. The room's sync code drives it exactly as it drives a film.
//
// It plays in YouTube's own embedded player (the IFrame Player API), straight
// from YouTube. The iframe sits under Sang's controls and doesn't take taps:
// Sang's buttons and gestures stay in charge.
//
// Two things differ on purpose:
// - It never reports "loading" once ready, so an ad or a slow connection on
//   one device doesn't stop the room; that device catches up afterwards.
// - It never fires play/pause events of its own: YouTube pausing itself (an
//   ad, "are you still watching?") must not pause everyone.
const PLAYING = 1, BUFFERING = 3, ENDED = 0;

let api = null;
function loadApi() {
  api ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const before = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { before?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { api = null; reject(new Error('YouTube didn’t load. Is this device online?')); };
    document.head.append(s);
  });
  return api;
}

const ERRORS = {
  2: 'That YouTube link doesn’t point at a video.',
  5: 'YouTube couldn’t play that video here.',
  100: 'That YouTube video isn’t available: it may be private or removed.',
  101: 'That YouTube video can’t be played here: its owner doesn’t allow it on other sites.',
  150: 'That YouTube video can’t be played here: its owner doesn’t allow it on other sites.',
  153: 'YouTube refused to play here (it needs to know which site is asking).',
};

export class YouTubeMedia extends EventTarget {
  constructor(after) {
    super();
    this.host = document.createElement('div');
    this.host.className = 'yt-host';
    this.host.hidden = true;
    after.after(this.host);
    this.player = null;
    this.ready = false;
    this.id = null;
    this.ytState = -1;
    this.rate = 1;           // what the page asked for
    this.applied = 1;        // what YouTube is actually playing at
    this.vol = 1;
    this.mute = false;
    this.tick = null;
    this.seekTo = null;      // { t, at }: a seek YouTube hasn't caught up with yet
  }

  // ------------------------------------------------------------ loading
  async load(id, start = 0) {
    this.id = id;
    this.ready = false;
    this.ytState = -1;
    this.host.hidden = false;
    // YouTube's own title and play button show until the first play: cover
    // them with the video's picture instead (Sang's controls are on top).
    this.host.classList.add('cover');
    this.host.style.backgroundImage = `url("https://i.ytimg.com/vi/${id}/hqdefault.jpg")`;
    this.emit('loadstart');
    let YT;
    try { YT = await loadApi(); } catch (err) { return this.fail(err.message); }
    if (this.id !== id) return;
    if (this.player) {
      this.player.cueVideoById({ videoId: id, startSeconds: start });
      return;
    }
    const div = document.createElement('div');
    this.host.replaceChildren(div);
    this.player = new YT.Player(div, {
      videoId: id,
      width: '100%',
      height: '100%',
      host: 'https://www.youtube-nocookie.com',
      playerVars: { controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, iv_load_policy: 3, cc_load_policy: 0, start: Math.floor(start), origin: location.origin, enablejsapi: 1 },
      events: {
        onReady: () => { this.player.getIframe().setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture'); this.cued(); },
        onStateChange: (e) => this.changed(e.data),
        onError: (e) => this.fail(ERRORS[e.data] || `YouTube error ${e.data}.`),
      },
    });
  }

  unload() {
    this.id = null;
    this.ready = false;
    this.host.hidden = true;
    clearInterval(this.tick);
    this.tick = null;
    try { this.player?.stopVideo(); } catch {}
  }

  cued() {
    if (!this.id) return;
    this.applyVolume();
    this.applied = 1;
    this.ready = true;
    clearInterval(this.tick);
    this.tick = setInterval(() => this.emit('timeupdate'), 250);
    for (const ev of ['loadedmetadata', 'durationchange', 'loadeddata', 'canplay', 'canplaythrough']) this.emit(ev);
  }

  changed(s) {
    this.ytState = s;
    if (s === 5 && !this.ready) this.cued();             // cueVideoById on a reused player
    if (s === PLAYING) { this.host.classList.remove('cover'); this.emit('playing'); this.emit('durationchange'); }
    if (s === ENDED) this.emit('ended');
    if (s === PLAYING && this.applied !== this.rate) this.setRate(this.rate);
  }

  fail(text) {
    this.error = text;
    this.emit('yterror');
  }

  emit(type) { this.dispatchEvent(new Event(type)); }

  // ------------------------------------------------------ <video>-alikes
  get readyState() { return this.ready ? 4 : 0; }
  // Never "seeking": a seek, like an ad, shouldn't make the room wait.
  get seeking() { return false; }
  get paused() { return !(this.ytState === PLAYING || this.ytState === BUFFERING); }
  get ended() { return this.ytState === ENDED; }
  get duration() { const d = this.ready ? this.player.getDuration() : 0; return d > 0 ? d : NaN; }
  // Right after a seek YouTube still reports the old time for a moment; until
  // it catches up, report where it was asked to go, so sync() doesn't seek
  // again and again.
  get currentTime() {
    if (!this.ready) return 0;
    const now = this.player.getCurrentTime() || 0;
    const s = this.seekTo;
    if (s) {
      const since = (performance.now() - s.at) / 1000;
      const want = s.t + (this.paused ? 0 : since * this.applied);
      if (Math.abs(now - s.t) > 0.75 && since < 4) return want;
      this.seekTo = null;
    }
    return now;
  }
  set currentTime(t) {
    if (!this.ready) return;
    t = Math.max(0, t);
    this.player.seekTo(t, true);
    this.seekTo = { t, at: performance.now() };
    setTimeout(() => this.emit('timeupdate'), 300);
  }

  // YouTube plays only some speeds (0.25 … 2). The gentle 0.95×/1.05× catch-up
  // isn't one of them, so drift is fixed by the jump in sync() instead.
  get playbackRate() { return this.rate; }
  set playbackRate(r) { this.rate = r; this.setRate(r); }
  setRate(r) {
    if (!this.ready || r === this.applied) return;
    const ok = this.player.getAvailablePlaybackRates?.() || [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
    if (!ok.includes(r)) return;
    this.player.setPlaybackRate(r);
    this.applied = r;
  }

  get volume() { return this.vol; }
  set volume(v) { this.vol = v; this.applyVolume(); }
  get muted() { return this.mute; }
  set muted(m) { this.mute = m; this.applyVolume(); }
  applyVolume() {
    if (!this.player?.setVolume) return;
    this.player.setVolume(Math.round(this.vol * 100));
    if (this.mute) this.player.mute(); else this.player.unMute();
  }

  get videoWidth() { return 16; }
  get videoHeight() { return 9; }

  // Resolves once it's really playing. If the browser won't start it without
  // a tap (autoplay rules), it rejects the way <video>.play() does.
  play() {
    if (!this.ready) return Promise.reject(new DOMException('Not ready', 'AbortError'));
    this.player.playVideo();
    return new Promise((resolve, reject) => {
      const t0 = performance.now();
      const check = () => {
        if (this.ytState === PLAYING) return resolve();
        if (this.ytState === BUFFERING && performance.now() - t0 < 15000) return setTimeout(check, 200);
        if (performance.now() - t0 > 3000) return reject(new DOMException('Needs a tap', 'NotAllowedError'));
        setTimeout(check, 200);
      };
      setTimeout(check, 200);
    });
  }

  pause() { if (this.ready) this.player.pauseVideo(); }

  requestPictureInPicture() { return Promise.reject(new DOMException('No picture-in-picture for YouTube', 'NotSupportedError')); }
}
