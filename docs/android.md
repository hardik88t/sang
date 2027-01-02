# The Android app

A small Kotlin app around Android's WebView. It shows the site from its real address, so the room, the circles and the
reactions are the same code as on the web, and it adds what a page can't do for itself.

| Folder | What |
| --- | --- |
| `packages/bridge` | The contract and the page's side. `openNative()` gives the page a `Native`: the app's version of everything, or a browser's |
| `packages/bridge/contract` | Examples of every call and event. The TypeScript and the Kotlin tests both read them, so a change on one side alone turns red |
| `android/core` | Everything that needs no Android: the contract in Kotlin, saved films, the rules for updates. Tested on a plain JVM |
| `android/app` | The app: window, page, calls, media buttons, small window, TV, updates, a player for films the page can't play |
| `android/decoders` | The film decoders that come with the app, built from the source of FFmpeg and dav1d. Needs Linux, ninja, pkg-config, Python and the NDK (`sdkmanager "ndk;30.0.16248370"`) |

```
cd android
./gradlew :core:test                                   seconds
./gradlew -Psang.origin=https://sang.example :app:lintDebug
SANG_ORIGIN=https://<the site> ./gradlew :app:assembleDebug
test/films.sh && test/update.sh build && test/site.sh && test/emulator.sh 36    needs a computer that can run an emulator
```

The site's address and the key are never in this repository. The address is `SANG_ORIGIN`; without it the app shows
`http://localhost:5173`, which is what the phone tests use.

## Rules

- **Add to the contract, never change it.** A phone may have an older app than the page it shows. The page asks
  `native.can('cast')` or finds `native.films` is `null`; it never asks for a version or a browser.
- **One address.** The bridge answers only our own origin, and only the main frame. No call takes a path or a command.
- **The app's own texts are in English and in Gujarati**, in `res/values` and `res/values-gu`: a new one goes in both.
  They're read with `words()`, in the language of the page, which says it at its start.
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
| A call | nothing: `features/phone/inCall.ts` tells the phone about the room's call, rests the camera while the app is out of sight, and `inEars()` picks the mic that keeps the film in stereo. `headphonesHelp()` says once, on a phone that can't take a film's echo away, that headphones do |
| Leaving the app | `useSmallWindow(going)` in `RoomHost.tsx`: while something goes on, the room becomes a small window over the other apps. Then `useStage().alone` says what is left, `'film'` or `'faces'`, and the frame shows nothing else |
| Full screen, turning, a lit screen | `native().fullscreen(on)`, `.orientation(to)`, `.keepOn(on)` |
| Sharing a link | `native().share({ title, url })` |
| Saving a film for offline | `native().films?.save(…)`, `.onChange(…)`, `.open(…)`: when `films` is there, the page's own saver stays out of it |
| A film the page can't play | `native().player`: `look` says what's in the file and what this phone can do with it, `open` loads it. See "The app's own player" |
| Sending to a TV | `native().cast?`: a page inside the app has no Chromecast of its own |
| The edges of the screen | nothing: `--safe-t`, `--safe-r`, `--safe-b` and `--safe-l` are right in both |
| The phone's back button | nothing: it follows the page's history, and a sheet that uses `useBackLayer` closes first |

With the screen off the page still says it is visible while a call or a film goes on, so it isn't put to sleep.
`document.visibilityState` is only `hidden` when nothing is going on. The service worker must leave `http://127.0.0.1` alone: that
is the phone handing over a saved film. The site only lets a page load from there when it hears that it is the app: from the name
`SangApp/<number>`, or from the cookie `sang-app`, because what a service worker asks for goes by the phone's own name.

## The app's own player

WebView plays no AC-3, E-AC-3, DTS or TrueHD, doesn't open AVI or MPEG-TS, shows no captions from inside a file, and
switches no sound tracks. Android's own player (Media3, `android/app/.../player`) does. It has the phone's decoders, and
decoders of its own for what a phone lacks. Films the page plays well stay in the page.

Some phones show only half of a film's pictures in a page, whatever the film: on one with a MediaTek chip the graphics driver took
65 ms to let go of each. The app's own player showed them all. So the page counts (`strain.ts`), and when a fifth is dropped twice
in a row the film goes over to the app's player while it plays (`handover.ts`): that one first goes along unseen and without a
sound, and takes over once it's in step, so the room neither waits nor jumps. A phone too busy for that in half a minute
tries again later, three times with one film. From then on films start there on this phone, and friends in a call are asked for
pictures that WebView decodes by itself, not in the chip (`costly`).

Its picture lies **under** the page (`Under.kt`). The page is clear there and draws everything else over it as always:
circles, reactions, lights, controls, words. So the page says where the picture is (`player.place`) each time it moves.

- The page follows the room and says play, pause, jump and how fast. The player only does it, and tells which second is on the
  screen at which moment. It never starts by itself.
- Words from the file come to the page ahead of their time (`player.words`). Pictures of words (PGS, VobSub, DVB) are drawn by the app.
- A jump lands on the very picture, not on the nearest key picture.
- When the phone's decoder gives up on a film, it's opened once more with the app's own. When that one can't either, the page
  has the film from the same place, if it plays it.

`FormatsTest.kt` tries every kind from `test/films.sh`, in the page and in the player, and writes what it measured into the notes.

**The app's own decoders** (`android/decoders`) are FFmpeg's, for what a phone may lack: AC-3, E-AC-3, DTS, TrueHD, and
pictures such as MPEG-2, MPEG-4 (DivX, Xvid) and VC-1, and H.264 or HEVC in a form its own decoder refuses. `build.sh` fetches
FFmpeg's source, checks it, and builds only those, with `decoders.c` around them; Gradle runs it and keeps the result until
something there changes. The first time takes about two minutes. AV1 comes from dav1d, by way of FFmpeg: from Android 14 on
every phone has it, before that it's up to its maker. VP9 is left to Android, which always has it.

- Their pictures go to the screen as red, green and blue. Up to Android 13 a surface refuses the colours films are stored in.
- 10 bits and HDR have a fast way of their own (`colours.c`): no phone decodes H.264 with 10 bits by itself, so for those films
  it's always used. HDR becomes what an ordinary screen shows. That's a lot of work for each picture, so all processors share it:
  with one alone a phone with eight small ones showed 9 pictures a second of an HDR film, now all 24.
- 4K without a chip for it is too much for a small phone, whatever is left out: 4 pictures a second came on the screen.
- Who draws on a surface keeps it, and the phone's decoder can't have it for the next film. So they hold it by a copy, and let
  that go with the film (`Renderers.kt`).

**Licences.** FFmpeg is used under the LGPL 2.1: nothing that is only under the GPL is switched on, and it must stay so. The GPL
doesn't go together with Google's Cast library in one app that is given to others, and that rules out the ready-made
builds for Media3 as well (nextlib, Jellyfin). The LGPL asks that people know FFmpeg is in the app, get its licence, and can put
a changed one in, and dav1d (BSD) that its licence is shown: `/licences.txt` on the site does so, and this repository has all it takes to build the app.

## Why it is like this

- **Sound.** Asking a mic for echo removal, noise removal or gain control puts the whole phone in call mode, and the film goes
  flat. In the app, with something in the ears, the page opens the mic with all three off and cleans the voice itself.
  Earphones let a little of the film into that mic, and nothing takes it out, so Clear Voice holds down what is far softer than
  the person instead of levelling it up (`packages/call/src/web/clear-voice.worklet.js`). `call.audio` says what is plugged in and whether the phone is in call mode. The app doesn't ask for Bluetooth, so WebView
  never picks a headset's own mic, which would do the same harm. Going into call mode and out of it silences everything for a
  second or two, so a mic that was on stays open until they leave the call, and only stops hearing (`packages/call/README.md`).
- **Echo.** On its speaker a phone's own canceller takes everything it plays out of the mic, films too, and WebView uses it where
  there is one. Without one WebView falls back to a canceller that only knows the friends' voices, so they hear the film
  faintly a second time, whichever player has it. The app says so in `echoes`, and the page tells the person once.
- **On its side** a phone is low, so on every page Android's clock, battery and buttons go away (`Screen.kt`); a swipe from the edge
  shows them for a moment. Where there's a line to swipe along instead of buttons it stays: it takes no room, and without it Android
  wants two swipes to go back. A film alone on the page, or `fullscreen`, takes that away as well.
- **Screen off.** WebView stops a film when its window is hidden. `SangWebView` doesn't tell it so while a call is on, or the
  film should play on, and `KeepAliveService` tells Android why the app is still busy.
- **Saved films** are files the app gives to the page from `http://127.0.0.1`, behind a secret made at each start. WebView
  can't take files over 2 GB from an app in another way. One loader per film: what the player waits for comes first.
- **Older phones** can have a WebView years behind their browser. The app asks for version 111 or newer
  (`MainActivity.oldestWebView`), and the site's build stops at a function such a WebView lacks (`apps/web/vite/oldPhones.ts`).
- **An address that ran out**: the film's state becomes `failed` with `expired`. Call `films.save` again with a new address;
  it carries on from where it was, even while it plays.

## The key

Android installs an update only if it's signed with the same key. `android/tools/make-key.sh` makes it once, on the owner's
computer, and gives GitHub a copy that only builds of the main branches can use. Losing it means everyone removes the app and
installs a new one, so the folder it names belongs in two places.

The key is given only to the `release` job of `.github/workflows/android.yml`. After a push to the base branch, and once the
emulated phones are green, `apps/server/scripts/build-app.ts` builds and signs it, and `release-app.ts` brings it to the site,
unless the signature isn't the known one. They're two steps, so that what brings it never has the key. The site takes it from
that job only: GitHub signs a note that says which job is asking (`apps/server/src/phone/release.ts`), so no key for this is
kept anywhere. A number that is there already is never given to another file, and the newest never goes back to a lower one.
The site then answers at:

| Address | For |
| --- | --- |
| `/app/sang.apk` | People: always the newest |
| `/app/latest.json`, `/app/<number>.apk` | The app, which looks for a newer version by itself |
| `/.well-known/assetlinks.json` | Android, so that room links open in the app |

Then the `live` job gets the app from the site as people do and opens it on an emulated phone (`android/test/live.sh`): the
signature has to be the known one, and the site's first page has to come up.

A build in this repository's own log or downloads would give the site's address away, so the app is only ever on the site.

The app updates itself without asking, so nothing unknown may get into a build. Gradle refuses every library whose checksum isn't
in `android/gradle/verification-metadata.xml`. After a change in `libs.versions.toml` this adds the new ones, on Linux:

```
./gradlew --write-verification-metadata sha256 -Psang.origin=https://sang.example \
  :core:test :app:lintDebug :app:assembleRelease :app:assembleDebug :app:assembleDebugAndroidTest
```

Without the key everything still builds: the test app (`Sang (test)`) has a name of its own and installs beside the real one.
