# Sang

*Sang* (संग, Hindi and Sanskrit for "together") is a watch party.
Watch a movie from your own movies folder together, in sync, in the browser.
One small Node server streams the files and keeps everyone's player on the
same second; the other person just opens a link over your Tailscale tailnet.

- **Synced play, pause and seek.** Whoever presses a button, both players follow.
  Small drift is corrected by gently speeding up or slowing down; big drift by a jump.
- **Rooms.** The home page lists rooms; each plays its own film with its own
  chat. A room can have a password, typed once per device. See below.
- **Waits for loading.** If one side is still buffering, the other waits, and the
  banner says who it's waiting for. "Play anyway" skips the wait.
- **Emoji reactions** float up over the video on both screens (keys `1` to `8`).
- **Chat** over WebSockets, with history for whoever joins late. Its heading
  shows how many people are in the room.
- **Fullscreen** keeps reactions and a small chat overlay on screen.
- **Picture in picture.** Its play/pause buttons, media keys and headsets stay in sync too.
- **Subtitles:** put `Movie.vtt` next to `Movie.mp4` and Captions appears in the settings sheet (`c` turns them on and off).
- **Installable** as an app (PWA) when opened over HTTPS with `tailscale serve`.
- Seeking anywhere is instant: the server answers HTTP range requests.
- **One click plays.** Play in the Library opens the film and starts it for everyone.
- **Saved on the phone while it plays.** Each viewer's device keeps the film as
  it streams and fetches the rest in the background; once it's all there it plays
  from the device, so a slow or dropping connection stops mattering. See below.
- **Google Drive links** play the original file straight from Google, not from this PC.
- **Library with Convert:** 📂 Library lists everything in the movies folder,
  and in any other folder the owner adds on the PC. Files a browser can't play
  (MKV, HEVC, AC3…) get a **Convert** button that makes an MP4 in `SANG_DIR`,
  apart from the originals, with live progress. It keeps the original's
  quality and size whenever it can (see below).
- **Video links** (from CloudStream or anywhere): share or paste a link and it
  plays for both of you, with all of the above. See below.

## Run it

Needs Node 20.12 or newer, and ffmpeg for converting.

```sh
git clone https://github.com/hardik88t/sang.git
cd sang
npm ci
cp .env.schema .env      # then fill in MOVIES_DIR and anything else you need
npm start
```

Then open <http://localhost:8080>: the home page lists the rooms. Open one
and pick a movie from the Library: it opens for everyone in that room.

### Setup: `.env`, checked by Varlock

Setup that belongs to this machine (port, folders, keys) lives in `.env`
next to `server.js`. `.env` is git-ignored; [`.env.schema`](.env.schema) is
committed and describes every variable, its type and its default.
[Varlock](https://varlock.dev) loads and checks them when Sang starts, so a
typo (a port that isn't a number, an encoder it doesn't know) stops it with a
clear message instead of a strange failure later. Anything set in the
environment wins over the file. `npx varlock load` shows what Sang will use,
with secrets hidden.

| Variable     | Default        | Meaning                                                  |
| ------------ | -------------- | -------------------------------------------------------- |
| `MOVIES_DIR` | `media/`       | The main folder to list movies from (subfolders included) |
| `SANG_DIR`   | `converted/`   | Where converted copies go                                 |
| `PORT`       | `8080`         | Port to listen on                                        |
| `HOST`       | `127.0.0.1`    | Address to bind; `tailscale serve` reaches it on localhost |
| `SANG_HTTPS_PORT` | `8443`    | The https port `bin/sang` serves on your tailnet         |
| `SANG_DRIVE_KEY` | (none)     | Google Drive API key, for Drive links (see below); or put it in `~/.config/sang/drive-api-key` |
| `SANG_SETTINGS_FILE` | `~/.config/sang/settings.json` | Where the switches and library folders are kept |

The two folder defaults are inside Sang's own folder; point them at your
films instead. Rooms, passwords and other state are kept in
`$XDG_STATE_HOME/watch-party` (usually `~/.local/state/watch-party`), never
in the repository.

### Day to day: switches, on the PC

What changes from one evening to the next isn't in `.env`: it's a switch,
kept in `settings.json` and changed from the PC (the `sang` command or the
Omarchy plugin), never from a web page. The server enforces every one of
them, so a page can't get round them.

| Switch | Default | |
| --- | --- | --- |
| `videoCalls` | on | Video calls in rooms (each person still turns their own camera on) |
| `voiceChat` | on | Voice chat |
| `chat` | on | Chat |
| `uploads` | on | Play from a phone |
| `guests` | on | Let visitors from the internet in (with the password) |
| `trustTailnet` | off | Devices on your tailnet skip the password |
| `maxPeople` | 8 | People per room (2 to 50) |
| `callMax` | 4 | Cameras per call (2 to 8) |

```sh
sang settings                          # show them
sang settings videoCalls=false maxPeople=4
```

### The `sang` command and the Omarchy plugin

[`bin/sang`](bin/sang) runs Sang as a systemd user service and looks after
it. Link it onto your PATH once:

```sh
ln -s "$PWD/bin/sang" ~/.local/bin/sang
sang setup && sang on        # writes sang.service, starts it
sang status                  # one line of JSON
sang help                    # everything else
```

Sang has three layers, each on top of the one before: **server** (`sang
on|off|restart`), **tailnet** (`sang tailnet on|off`, an https address on
your Tailscale network) and **internet** (`sang funnel on|off`, Tailscale
Funnel). Turning one off turns off the ones above it.

On [Omarchy](https://omarchy.org), the plugin in
[`plugins/omarchy`](https://github.com/hardik88t/sang-omarchy) (a git
submodule) puts all of this in the bar: the three layers, the password, who's
in each room with a Kick button, the switches, the library folders and
restart. It runs `sang` for everything, so there's one set of rules.

```sh
omarchy plugin add --yes https://github.com/hardik88t/sang-omarchy
omarchy bar put hardik88t.sang
```

## Share it over Tailscale (HTTPS, installable)

Both of you need to be on the same tailnet (invite your partner's account, or
share just this machine with them from the Tailscale admin console). Turn on
MagicDNS and HTTPS certificates in the admin console (DNS page), then:

```sh
tailscale serve --bg 8080
tailscale serve status        # shows the https://<machine>.<tailnet>.ts.net address
```

Send that `https://…ts.net` address to your partner. Because it is real HTTPS,
the browser offers to install it as an app: Chrome or Edge shows an install
icon in the address bar; on Android use "Add to Home screen"; on iPhone use
Share → "Add to Home Screen".

`tailscale serve` hands traffic to the server on localhost, so you can start it
with `HOST=127.0.0.1` and nothing else on the network can reach it. Stop
serving with `tailscale serve --https=443 off`.

## Sang's password, and opening it to the internet

Sang has **one password**, and it covers everything but this PC: every room,
the Library and the list of rooms. A device types it once and stays signed
in for 30 days; changing or removing it signs every device out. Room
passwords still apply on top.

```sh
sang password --prompt       # set or change it (typed twice, never echoed)
sang password --clear        # remove it
```

Devices on your tailnet are asked too, unless you turn on `trustTailnet`.
Tailscale adds the visitor's tailnet login to every request it forwards (and
drops a forged one), so Sang can tell your tailnet from the internet.

For someone who isn't on your tailnet, Tailscale Funnel makes the same
`https://<machine>.<tailnet>.ts.net:8443` address reachable from anywhere:

```sh
sang funnel on               # needs the password first
sang funnel off              # back to tailnet only
```

Without a password Sang refuses visitors from the internet altogether, and
`sang funnel on` won't start. With `guests` off they're refused even with
the password.

The password is set from this PC only, through the server's admin key
(`secret` in the state folder), and stored as an scrypt hash in
`~/.local/state/watch-party/site.json`.

### Firewall note (only for plain http://100.x.y.z:8080)

If you skip `tailscale serve` and open the server directly on its tailnet IP,
your firewall has to let the port in on the Tailscale interface. With ufw:

```sh
sudo ufw allow in on tailscale0 to any port 8080 proto tcp
```

With firewalld: `sudo firewall-cmd --zone=trusted --add-interface=tailscale0 --permanent && sudo firewall-cmd --reload`.

Plain HTTP works for watching, but the app can't be installed and some
browsers limit features on non-HTTPS pages, so `tailscale serve` is the better route.

## Saved on the phone while it plays

Pick a film and it starts at once, streamed from the PC. At the same time the
viewer's browser saves the whole film onto the device in the background. The
chip next to the title shows how far it has got (`↓ 37%`), then `✓ Saved`.

- The player never switches source: Sang's service worker (`public/sw.js`)
  hands it every piece it already has from the device and fetches only what's
  missing. Once the last piece is saved, playback is entirely local, so there
  is nothing to switch over and no break.
- The film is saved in 1 MiB pieces (Cache Storage, `public/filmstore.js`).
  If the connection drops, saving waits and goes on from the first missing
  piece: at most the one unfinished piece is fetched again, never the whole
  film. The pieces outlast a reload, so reopening the film carries on too.
- Pieces just ahead of where the player is come first; after a seek, saving
  starts again from there (`public/saver.js`). A Web Lock per piece makes sure
  the player and the background saver never download the same bytes twice.
- Play, pause, seek, speed and hold-for-2× are unchanged: they act on the
  player, wherever its bytes come from.
- Saved films stay on the device until the viewer deletes them. Only when a
  new film needs the room do older ones go: partly saved films first, then
  the ones watched longest ago. A film that still doesn't fit isn't saved
  (it still plays).
- It needs HTTPS (the `tailscale serve` address) and works for files from the
  movies folder and Google Drive. The PC's own browser (`localhost`) saves
  nothing, since the film is already there.

A film plays without pausing once the connection is faster than the film's
bitrate, or once enough of it is saved ahead of the playhead. If the host's
upload is slower than the film, use a Google Drive link instead (below), or
give it a head start: open the film, pause, and let the chip climb before
pressing play.

A saved copy is checked against the file on the PC each time the film is
opened (by its size and modification time). If the file changed since it was
saved (converted again, or replaced), the old copy is dropped and the new one
saved, so ✓ Saved always means the file the room is playing. The Saved films
list also says when a saved copy no longer matches the PC's file.

## Watch a saved film offline

With no connection to the PC (the network or Tailscale down, the PC off), a
viewer can still open Sang and watch any film saved on their device, on
their own.

- **Sang opens offline.** The service worker keeps Sang's pages and scripts on
  the device. Pages come from the PC when it answers within 3.5 s, otherwise
  from the device; after one miss it goes straight to the device for 30 s
  (still checking the PC in the background), so a PC that's away doesn't make
  every page wait.
- **Saved films**, on the home page ("Saved on this phone") and in a room's
  menu, list each film with its size (or how much of it is saved), where you
  left off, **Play**, and **Delete** (tap twice) to free the space. Below the
  list: what they take, what's free, and whether the browser keeps them for
  good (an installed Sang usually does; otherwise the browser may clear them
  if the phone runs very low on space).
- **Playing one alone.** It plays in the room's player, with captions (saved
  with the film), 2× hold, seek and speed, but the buttons move only your
  player. Where you were is remembered per film. A film saved before this
  version has no details stored and asks to be played once in a room first.
- **When the connection drops mid-film**, after a few seconds the film plays on
  from the device (as far as it is saved) and the buttons work on your player
  alone; a note offers Saved films.
- **When it comes back**, you're back with the room straight away, wherever
  it is (see "When someone's connection drops" below). A film you picked
  from Saved films on purpose is the exception: a note says what the room is
  doing and **Rejoin the room** takes you back to it; picking something from
  the Library or sharing a link also rejoins.

## Play from Google Drive

For when the PC's upload is slow (a phone hotspot): put the film on Google
Drive once and every viewer pulls the original file straight from Google.

1. Upload the film (an MP4 with H.264 and AAC, like the Library's Convert makes)
   to Google Drive.
2. Share it: **General access → Anyone with the link** (Viewer).
3. In the room, **Play a link**, paste the Drive link (`drive.google.com/file/d/…`),
   **Play for everyone**.

Each player reads the file through the Drive API (`files.get?alt=media` with
range requests): full quality, never Drive's re-compressed preview, and
seeking works. Sync is the same as for any film, and phones save it as it
plays (see above). The server only asks Drive for the file's name and size.

**The API key** is your own. In the Google Cloud console, make a project for
Sang, enable only the Google Drive API, and create an API key restricted to
the Drive API and, under website restrictions, to the addresses Sang is
served from (your `https://…ts.net` address, `http://localhost:8080/*`,
`http://127.0.0.1:8080/*`): every viewer's browser sees the key. Put it in
`.env` as `SANG_DRIVE_KEY` (or in `~/.config/sang/drive-api-key`); it never
goes in the repository. The server itself asks Drive for a file's name and
size with `http://localhost:<PORT>/` as the Referer; set `SANG_DRIVE_REFERER`
when that isn't one of the allowed addresses.

Drive may refuse a public file that has been downloaded a great deal in a day
("too many downloads"); Sang says so. Try later, or upload a fresh copy.

## Play a YouTube video together

Paste a YouTube link in **Play a link** (room menu), or share it to Sang from
the YouTube app. Watch pages, `youtu.be`, Shorts, live and `music.youtube.com`
links all work, and a start time (`t=90`, `t=1m30s`) is kept.

- Every browser plays it straight from YouTube in YouTube's embedded player;
  nothing goes through the PC. Sang's own controls drive it, so play, pause,
  seeking, speed and hold-for-2× stay in sync as they do for films.
- An ad (or a slow connection) on one device doesn't hold up the room: that
  device catches up once it's playing again.
- If the owner doesn't allow it on other sites, or it's private or removed,
  Sang says so and nothing changes for the room.
- It shows up in Recently played with its picture, and resumes where you were.
- The mpv bridge follows along too: mpv plays YouTube through yt-dlp.
- No picture-in-picture, captions or audio-track choice for YouTube videos.

## Play a video link (CloudStream and friends)

Besides the movies folder, Sang can play a video link: a direct
`.mp4`/`.webm` file or an HLS stream (`.m3u8`). The server fetches the video
itself and passes it to both players, so links that need a Referer work, and
both of you get the video from the same place.

**From CloudStream on Android**

1. Open Sang at its `https://…ts.net` address in Chrome and install
   it (⋮ → Add to Home screen / Install app). Installing is what puts
   **Sang** in Android's share menu.
2. In CloudStream, long-press the episode and pick a source, then:
   - **Copy link**, open Sang, tap **🔗 Link** → **Paste** → **Play for both**; or
   - **Play in browser**, and in Chrome use ⋮ → **Share** → **Sang**.
3. The link box opens with the link filled in. Tap **Play for both**.

If CloudStream offers a share option for the link, sharing to **Sang**
works the same way. The external-player chooser can't list Sang:
that list only holds installed Android video player apps.

**Headers.** Some sources only answer requests that carry the Referer of the
site they came from. A copied link doesn't include it, so if the box says the
host refused (HTTP 403), open **Headers** and add, for example,
`Referer: https://the-site.example/`. Links in the Kodi style
`https://…/video.m3u8|Referer=https://…` carry their headers along.

**What plays**

| Link                                                    | Plays?                                                    |
| ------------------------------------------------------- | --------------------------------------------------------- |
| Direct MP4 / WebM (H.264 + AAC), no headers needed      | Yes                                                       |
| HLS `.m3u8`, including AES-128 encrypted segments       | Yes                                                       |
| Either of those needing Referer / Origin / User-Agent / Cookie | Yes, once you add the header in the box           |
| Links that expire                                       | Yes while valid; when one expires mid-film, share a fresh one |
| Links locked to the phone's IP address                  | Usually, if the phone is on the same internet connection as this machine |
| MKV, HEVC (H.265), AC3/DTS audio                         | No: the browser can't decode them                         |
| DASH `.mpd`                                             | No (not supported yet)                                    |
| DRM-protected (Widevine) streams                        | No                                                        |
| Embed/player web pages, torrents, magnet links          | No: it needs the video link itself                        |
| Sites behind a Cloudflare "checking your browser" page  | No                                                        |

Sang says why when a link can't play (expired, refused, web page
instead of video, DASH).

## Library folders

The Library shows the movies folder (`MOVIES_DIR`), the converted copies
(`SANG_DIR`) and any other folder the owner adds **on the PC**:

```sh
sang folder add ~/Videos/Shorts      # or: sang folder pick (a folder chooser)
sang folder remove shorts
```

or **Add a folder** in the Omarchy plugin. A web page can't browse the PC or
add a folder, and the server serves only video files inside these folders:
anything else, a `..` in a path, or a folder that isn't listed gets a 404.
Folders can't overlap, and the whole disk, the home folder and system
folders can't be added. Removing a folder takes it out of the library
without touching its files.

## Convert MKV (or anything else) to browser-friendly MP4

The easy way: open **📂 Library**, and press **Convert** next to the file.
Both of you see the progress, and the film then plays from the converted copy.
The original is never changed or deleted. One file converts at a time; others
wait their turn, and Cancel removes the half-made file.

Converted copies all go to **`SANG_DIR`**, in a folder per library folder
with the same layout as the originals (`Films/Show/Ep 1.mkv` becomes
`<SANG_DIR>/Films/Show/Ep 1.mp4`), so deleting that folder removes every one
of them in one go. Text subtitles in the file become `.vtt` files there, and other
languages to listen in become `.m4a` files.

Converting changes as little as it can:

- **Video your browser plays is copied, not re-encoded.** The device that
  presses Convert says which codecs it plays: Chrome on Android plays HEVC
  (H.265), so from the phone an HEVC MKV just moves into an MP4, keeping its
  picture and its size (a 515 MB episode stays about 515 MB). H.264 is always
  copied.
- **Otherwise it re-encodes to H.264, never above the original's bitrate**
  (on the NVIDIA GPU when there is one, about 8× real time; on the CPU about
  5×). A copy for a device that can't play HEVC is therefore about the same
  size as the original, a little softer.
- **AAC and MP3 sound is copied**; anything else (AC3, DTS…) becomes AAC stereo.
- **A copy can't balloon:** one that comes out more than 15% bigger than the
  original is thrown away and the conversion reported as failed.

Note that a copy made from the phone with HEVC inside won't play on a browser
without HEVC (most desktop browsers on Linux); converting it from such a
browser makes an H.264 copy instead, which replaces it. Set
`WATCH_PARTY_ENCODER=libx264` to force the CPU encoder.

By hand, a full re-encode is roughly this. Browsers reliably play MP4 with H.264 video and AAC audio. Most MKVs carry
codecs (HEVC, AC3/DTS 5.1, …) that won't play, and the list marks them with
"may not play". Convert once:

```sh
ffmpeg -i "Movie.mkv" \
  -map 0:v:0 -map 0:a:0 \
  -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
  -c:a aac -ac 2 -b:a 192k \
  -movflags +faststart \
  "Movie.mp4"
```

- `-map 0:a:0` takes the first audio track; use `0:a:1` etc. for another
  language (`ffprobe Movie.mkv` lists them).
- `-ac 2` downmixes surround to stereo, which every browser and laptop speaker handles.
- `-movflags +faststart` puts the index at the front so playback and seeking start at once.
- If the video is **already H.264**, skip the slow re-encode and only fix the audio:
  replace `-c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p` with `-c:v copy`.

Pull the subtitles out into a `.vtt` file with the same name:

```sh
ffmpeg -i "Movie.mkv" -map 0:s:0 "Movie.vtt"
```

(That works for text subtitles such as SRT or ASS. Picture-based ones, PGS or
VobSub, can't be converted this way.)

## Rooms and passwords

The home page (`/`) lists every room with how many people are inside and
whether it has a password. **New room** asks for a name and an optional
password. Each room has a plain link, `/r/<name>` (for example
`https://<machine>.<tailnet>.ts.net/r/movie-night`): send it to whoever
should join. The first run makes one room, "Movie night".

- Each room has its own film, position, speed, chat and voice chat.
- **Password:** whoever opens a locked room types it once; that device then
  stays signed in to the room for 30 days (an HttpOnly cookie signed by the
  server, so no accounts). Who is inside a locked room is hidden from the
  home page until you're in.
- In the room's menu (your avatar): **Share** the link, **change or remove
  the password** (a new password signs everyone else out of the room),
  **sign out** on this device, **leave** (back to all rooms), or **delete**
  the room.
- Wrong guesses are slowed down: after three, each try waits longer, up to
  five minutes.
- Passwords are stored as scrypt hashes in `~/.local/state/watch-party/rooms.json`;
  the signing key is `secret` next to it. Deleting `secret` signs every
  device out of every room.

## Play from a phone

In a room's menu, **Play from this phone** (on a computer: *Play from this
device*) picks a video on the phone and sends it to the PC, with progress and
a Cancel button. It lands in `From phones/` in the movies folder (nothing is
overwritten; a second file with the same name gets ` (2)`), and starts for
everyone in the room as soon as it's all there. Keep the page open while it
sends. Phones' own MP4s play as they are; anything else can be converted in
the Library like any other file.

Controlling the PC from the phone needs nothing extra: play, pause and seek
on the phone move everyone, mpv included.

## On this PC

The server listens on `http://localhost:<PORT>`, so on the PC itself open
<http://localhost:8080>: no Tailscale and no password needed. The tailnet
address is the one to send to others.

`sang status --full` prints the rooms, who's in each, the switches and the
folders as JSON; `sang kick <room> <person id> [minutes]` removes someone
for a while (10 minutes unless you say). `node ctl.js control <room>
play|pause|toggle|back|forward|faster|slower` controls a room, for scripts.

## Watch in mpv on the PC

The one at the PC can watch in [mpv](https://mpv.io) instead of a browser
tab: mpv joins the party as another viewer.

```sh
node mpv-sync.js ["/path/to/films/Some Film.mkv"]   # reads PORT and MOVIES_DIR from .env
```

- Play, pause and seek in mpv go to everyone; what the others do moves mpv,
  with the same drift correction the browsers use.
- Given a file, it starts that movie for everyone. Opening another file in
  mpv (drag it in) does the same, if it is in the movies folder.
- For a converted file, the room plays the MP4 and mpv plays the original
  next to it: full quality, 5.1 sound and its own subtitle tracks, with no
  waiting for a conversion on the PC side. Phones still need the converted
  copy, so a file with none asks you to convert it in the Library first.
- Shared links play in mpv through the same proxy the browsers use.
- Reactions and chat messages show on mpv's screen.

mpv joins the busiest room; `--room movie-night` (or `WATCH_PARTY_ROOM`)
picks one. A locked room needs no password here, since the bridge runs on
the server's machine and signs itself in.

Options: `--url`, `--movies`, `--name "Alex (mpv)"` (your name in the party), and anything
after `--` goes to mpv. `WATCH_PARTY_DEBUG=1` logs mpv's events.

## Hold for 2×

Press and hold the video (finger or mouse) to play at 2× for everyone, with
a "2×" badge on every screen (and the holder's name on the others'); let go
and it goes back to the speed before. A line in the chat says who is
holding. If the holder leaves mid-hold, the speed goes back too.

## Player settings

The gear on the video opens: playback speed (0.25× to 2×, the same for
everyone, mpv included), captions (off or which track) and their size, audio
track (when there is more than one), fit or fill, and a screen lock that
ignores touches until you tap Unlock.

Extra tracks are files next to the video: `Film.vtt` and `Film.<name>.vtt`
are subtitles (a `WEBVTT English` first line names `Film.vtt`), and
`Film.<name>.m4a` is another language to listen in, played in step with the
video. Converting an MKV writes all of these from its own tracks.

## Voice chat

The mic in the chat header turns your voice on (the browser asks for the
microphone once). Pick per person, from the chip in the voice bar:

- **Push to talk**: hold *Hold to talk* (or `v` on a keyboard).
- **Open mic**: your mic is on until you tap *Mute*.

You hear the others whether or not your own mic is on. A green ring shows
who is talking, and the film dips to a quarter of its volume while someone
else talks. Headphones keep the film's sound out of your mic.

Audio goes straight between your devices over WebRTC; the server only passes
along the setup messages. Both ends are on the tailnet, so no STUN or TURN
server is used.


## Video call

The camera button in the chat header starts a video call in the room, or
joins the one that's going (it shows how many are in it, like 2/4, and lights
up white while you're in it). A call holds four people at most; the server
turns away a fifth until someone leaves. While a call is going and you're not
in it, a round camera button also shows over the film, so you can join in
fullscreen with the chat put away.

Faces show as round bubbles, at first in the top right of the film, yours
last (mirrored). Drag any of them anywhere on the screen; one that sits over
the film dims so the picture shows through. During the film they're plain
faces (someone with their camera off shows as their initial). Tap one for its
card: their name over a row of round icon buttons, with no words on them.
Each icon shows how things are now, not what pressing it does: a mic (or, for
someone else, a speaker) means you hear them, a crossed-out one on white means
muted; a camera means video shows, a crossed-out one on white means it's off.
On your own bubble they're your mic and camera; on someone else's they mute
them or hide their video on your device only. Then smaller, bigger, and the
red hang-up button that leaves the call. Hovering or a screen reader gives
each button's meaning, such as "Your mic is muted: unmute it". Where each
bubble sits and its size are remembered on the device.

Cameras are kept small (about 320x240 at 15 frames a second) since they're
only bubbles. A device with no camera joins with its mic. Joining a call
leaves voice chat, and the other way round, since the call already carries
your voice.

Like voice chat, pictures and sound go straight between the browsers (WebRTC);
Sang's server only passes the setup messages between people in the call. The
film keeps its sync as usual. Headphones keep the film's sound out of your mic.

## Keyboard

| Key                | Does                          |
| ------------------ | ----------------------------- |
| `Space` / `k`      | Play / pause (for both)       |
| `←` / `→`, `j` / `l` | Back / forward 10 s         |
| `<` / `>`          | Slower / faster (for both)    |
| `v` (hold)         | Talk, in push to talk         |
| `f`                | Fullscreen                    |
| `p`                | Picture in picture            |
| `c`                | Captions on / off             |
| `m`                | Mute (just you)               |
| `1` to `8`         | Send a reaction               |

Volume, mute, captions and audio track are yours alone; play, seek and speed
are shared.

The layout follows how the screen is held, not its width. Held upright
(portrait), the chat sits under the video; held sideways (landscape), it is a
column beside it. Turning the phone switches between the two at any time, in
fullscreen or not. In fullscreen the chat button (an outline when the chat is
hidden, filled white when it shows) puts it away so the film takes the whole
screen. Sideways in fullscreen, drag the chat by its header to float it over
the film; drop it on the right edge to dock it again.

Notes that pop up (the banner over the video, Undo in the library, the home
page's note) all go away with their × or a swipe sideways or up. A dismissed
banner stays away until something new happens; the soft ones (offline,
rejoin) also fade with the controls.

## How the sync works

The server keeps the room's clock: which movie, the position, and whether it
should be playing. Buttons don't change your player directly; they ask the
server, which tells every player (yours included) the new state, and each
player lines itself up with it. The room only actually runs when someone has
pressed play, nobody has asked to hold on, and every player reports it has
enough video loaded. While it runs, the server re-sends the clock every few
seconds and each player corrects any drift.

Small drift is corrected by playing a little faster or slower (5%, or 10%
when it's over a second off) until the player is back in step; more than
2 seconds off, it jumps.

### When someone's connection drops

The room doesn't wait for them: it keeps playing for everyone else, and on
their phone the film plays on alone from its saved copy (as far as it's
saved). The server and each page ping each other every 5 seconds, so a
connection that has gone quiet is noticed even when the phone never says
goodbye; someone silent for 7 seconds no longer holds the room up as
"loading".

If they're back within 30 seconds of the server last hearing from them,
nothing happens for anyone else: their page rejoins by itself and catches up
(a speed nudge for a second or two off, a jump for more). If they're still
gone after 30 seconds, the room pauses and the chat says who it's paused for;
anyone can press play to carry on without them. When they return, their
player jumps to wherever the room is. Closing the page on purpose never
pauses anyone.

The browser may refuse to start video that the viewer hasn't clicked on yet;
if that happens a "Tap to join playback" button appears, and the other side
waits until it's tapped.

On iPhone, fullscreen uses the system video player, so reactions and the chat
overlay aren't visible there; everything else works.

## Host it on Cloudflare (optional)

`worker/` runs Sang as a website on Cloudflare: a Worker serves the same
page, each room is a Durable Object running the same room engine
([`room.js`](room.js)), and accounts live in D1. Films come from links only
(Google Drive, YouTube or a direct video link): every browser loads the film
straight from its source, so no video passes through Cloudflare. Rooms keep
going with your PC off.

- **Accounts:** a username and password (PBKDF2), a 30-day session cookie, no
  email. The first account is the admin and needs the setup code
  (`SANG_SETUP_CODE`). After that, sign-ups are closed unless `SANG_SIGNUPS`
  is `open`.
- **Guests:** anyone with a room's link joins with just a name. Room ids end
  in random letters and only signed-in people see the list, so the link is
  the invite.
- **Switches:** `SANG_SWITCHES` (JSON, e.g. `{"videoCalls":false}`), the same
  ones as on the PC. Uploads are always off.

To run your own:

```sh
npx wrangler login
npx wrangler d1 create sang                  # put its id in .env as SANG_D1_ID
echo 'SANG_WORKER_DOMAIN=sang.example.com' >> .env   # a domain on your Cloudflare account
npm run worker:deploy                        # builds, migrates D1, deploys
npx wrangler secret put SANG_SETUP_CODE -c worker/wrangler.jsonc
npx wrangler secret put SANG_DRIVE_KEY -c worker/wrangler.jsonc   # optional, for Drive links
```

`npm run worker:build` writes `worker/wrangler.jsonc` from
[`worker/wrangler.example.jsonc`](worker/wrangler.example.jsonc) and your
`.env`, so the domain and Cloudflare ids stay out of the repository. For Drive
links, add `https://<your domain>/*` to the API key's website restrictions.
`npm run worker:dev` runs it locally (put `SANG_SETUP_CODE=…` in
`worker/.dev.vars`).

## Tests

```sh
npm test
```

Covers the movie list, range requests and ETags, path safety, the password
and who it asks, the switches and kick, library folders, one-click play, Drive links, the play / pause /
seek / hold / waiting / chat / reaction messages between two clients, and
video links: Referer handling, expired links, HLS playlist rewriting, the
proxy's host limits and the Android share target.

## License

MIT: see [LICENSE](LICENSE).
