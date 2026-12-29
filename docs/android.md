# The Android app

A small Kotlin app around Android's WebView. It shows the site from its real address, so the room, the circles and the
reactions are the same code as on the web, and it adds what a page can't do for itself.

| Folder | What |
| --- | --- |
| `packages/bridge` | The contract and the page's side. `openNative()` gives the page a `Native`: the app's version of everything, or a browser's |
| `packages/bridge/contract` | Examples of every call and event. The TypeScript and the Kotlin tests both read them, so a change on one side alone turns red |
| `android/core` | Everything that needs no Android: the contract in Kotlin, saved films, the rules for updates. Tested on a plain JVM |
| `android/app` | The app: window, page, calls, media buttons, small window, TV, updates |

```
cd android
./gradlew :core:test                                   seconds
./gradlew -Psang.origin=https://sang.example :app:lintDebug
SANG_ORIGIN=https://<the site> ./gradlew :app:assembleDebug
test/film.sh && test/update.sh build && test/site.sh && test/emulator.sh 36    needs a computer that can run an emulator
```

The site's address and the key are never in this repository. The address is `SANG_ORIGIN`; without it the app shows
`http://localhost:5173`, which is what the phone tests use.

## Rules

- **Add to the contract, never change it.** A phone may have an older app than the page it shows. The page asks
  `native.can('cast')` or finds `native.films` is `null`; it never asks for a version or a browser.
- **One address.** The bridge answers only our own origin, and only the main frame. No call takes a path or a command.
- **The page decides, the app does.** What to save, when the room pauses, what the TV shows: all in the page.

## In the page

`native()` from `apps/web/src/app/native.ts` gives what this device can do, in the app and in a browser, the same way. What only the
app has is `null` in a browser, so there is nothing to ask about "is this the app?".

| When | Do |
| --- | --- |
| A film shows, or another one | `native().media.set({ title, room, art, duration, canSeek, background })`. `background: true` lets it go on with the screen off and behind other apps |
| It plays, stops or jumps | `native().media.state({ playing, at, rate, atWall: Date.now() })`; not on every tick |
| A button on the lock screen or the headphones | `native().media.onButton(({ do, to, by }) => …)`: ask the room, as the page's own button does |
| The film or the room is left | `native().media.clear()` |
| A call | nothing: `features/phone/inCall.ts` tells the phone about the room's call, rests the camera while the app is out of sight, and `inEars()` picks the mic that keeps the film in stereo |
| Leaving the app | `useSmallWindow(going)` in `RoomHost.tsx`: while something goes on, the room becomes a small window over the other apps. Then `useStage().alone` says what is left, `'film'` or `'faces'`, and the frame shows nothing else |
| Full screen, turning, a lit screen | `native().fullscreen(on)`, `.orientation(to)`, `.keepOn(on)` |
| Sharing a link | `native().share({ title, url })` |
| Saving a film for offline | `native().films?.save(…)`, `.onChange(…)`, `.open(…)`: when `films` is there, the page's own saver stays out of it |
| Sending to a TV | `native().cast?`: a page inside the app has no Chromecast of its own |
| The edges of the screen | nothing: `--safe-t`, `--safe-r`, `--safe-b` and `--safe-l` are right in both |
| The phone's back button | nothing: it follows the page's history, and a sheet that uses `useBackLayer` closes first |

With the screen off the page still says it is visible while a call or a film goes on, so it isn't put to sleep.
`document.visibilityState` is only `hidden` when nothing is going on. The service worker must leave `http://127.0.0.1` alone: that
is the phone handing over a saved film. The site only lets a page load from there when it hears that it is the app: from the name
`SangApp/<number>`, or from the cookie `sang-app`, because what a service worker asks for goes by the phone's own name.

## Why it is like this

- **Sound.** Asking a mic for echo removal, noise removal or gain control puts the whole phone in call mode, and the film goes
  flat. In the app, with something in the ears, the page opens the mic with all three off and cleans the voice itself.
  `call.audio` says what is plugged in and whether the phone is in call mode. The app doesn't ask for Bluetooth, so WebView
  never picks a headset's own mic, which would do the same harm.
- **Screen off.** WebView stops a film when its window is hidden. `SangWebView` doesn't tell it so while a call is on, or the
  film should play on, and `KeepAliveService` tells Android why the app is still busy.
- **Saved films** are files the app gives to the page from `http://127.0.0.1`, behind a secret made at each start. WebView
  can't take files over 2 GB from an app in another way. One loader per film: what the player waits for comes first.
- **An address that ran out**: the film's state becomes `failed` with `expired`. Call `films.save` again with a new address;
  it carries on from where it was, even while it plays.

## The key

Android installs an update only if it's signed with the same key. `android/tools/make-key.sh` makes it once, on the owner's
computer, and gives GitHub a copy that only builds of the main branches can use. Losing it means everyone removes the app and
installs a new one, so the folder it names belongs in two places.

The key is given only to the `release` job of `.github/workflows/android.yml`. After a push to the base branch, and once the
emulated phones are green, it builds the app, refuses to go on if the signature isn't the known one, and uploads it with
`apps/server/scripts/release-app.ts`. The site then answers at:

| Address | For |
| --- | --- |
| `/app/sang.apk` | People: always the newest |
| `/app/latest.json`, `/app/<number>.apk` | The app, which looks for a newer version by itself |
| `/.well-known/assetlinks.json` | Android, so that room links open in the app |

A build in this repository's own log or downloads would give the site's address away, so the app is only ever on the site.

Without the key everything still builds: the test app (`Sang (test)`) has a name of its own and installs beside the real one.
