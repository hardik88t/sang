# Sang

*Sang* (संग, Hindi and Sanskrit for "together") is a watch party.
Watch a movie from your own movies folder together, in sync, in the browser.
One small Node server streams the files and keeps everyone's player on the
same second; the other person just opens a link over your Tailscale tailnet.

![The home page: rooms, continue watching and films as cards](docs/home.png)

![A room on a laptop: the film, its room below, live chat beside it](docs/watch.png)

<img src="docs/phone.png" alt="The same room on a phone, held upright" width="270">

The pictures are of [`docs/demo.js`](docs/demo.js), which makes ten small
test films, two libraries (Films and Shows) and two rooms so you can try Sang
without your own movies.

- **Synced play, pause and seek.** Whoever presses a button, both players follow.
  Small drift is corrected by gently speeding up or slowing down; big drift by a jump.
- **Rooms.** The home page lists rooms; each plays its own film with its own
  chat. A room can have a password, typed once per device. See below.
- **Waits for loading.** If one side is still buffering, the other waits, and the
  banner says who it's waiting for. "Play anyway" skips the wait.
- **Emoji reactions** float up over the video on everyone's screen, half see-through so the film shows through. The smiley in the controls (or `r`) opens a small reactions bar over the film that stays until closed; using it never brings the controls up. `Shift 1` to `Shift 8` send them too. Everyone sets up their own bar in Settings → Reactions, or in the player's app settings: drag to reorder, drag one in from the list or tap it to add it, drag one off to remove it. The first eight are the ones on the keyboard. Each person can turn others' reactions off. They rise with reduced motion on too. **Special effects** play for everyone when people tap fast or together: hearts gather in a bubble that bursts when the tapping stops, 🔥 lights the bottom edge, 👏 runs along the call circles, 😂 from two people shakes the picture, crying or shocked ones dim it, 🍿 pops along the bottom, 🎉 throws confetti, 😘 leaves lip prints at the sides, 👻 floats across, and the same one from everybody at once makes one big burst. Hold a reaction down to send a big one, or longer for a huge one that sets off its effect by itself. A device that starts dropping frames of the film skips the effects for a minute. Each person can turn them off.
- **Reactions on the timeline.** Small emojis over the seek bar show where in the film people in this room reacted.
- **Chat** over WebSockets, with history for whoever joins late. Its heading
  shows how many people are in the room. The smiley on a message adds your reaction
  to it (the same one again takes it back), and it says who is typing. Send just `.`
  for this moment of the film, as a time anyone can tap to go there; words may
  follow it (`. look at that`).
- **Fullscreen** keeps reactions, and new chat messages pop up for a few seconds while the chat is put away.
- **Picture in picture.** Its play/pause buttons, media keys and headsets stay in sync too.
- **Subtitles:** put `Movie.vtt` next to `Movie.mp4` and Captions appears in the settings sheet (`c` turns them on and off).
- **Installable** as an app (PWA) when opened over HTTPS with `tailscale serve`.
- Seeking anywhere is instant: the server answers HTTP range requests.
- **One click plays.** Play in the Library opens the film and starts it for everyone.
- **Saved on the phone while it plays.** Each viewer's device keeps the film as
  it streams and fetches the rest in the background; once it's all there it plays
  from the device, so a slow or dropping connection stops mattering. See below.
- **Google Drive links** play the original file straight from Google, not from this PC.
- **Solo first.** Tap a video to watch it alone, then carry on in a room from the
  same second.
- **Library and playlists.** Every link you play is kept in your Library.
  Collect videos into playlists, follow a Drive folder or a YouTube playlist,
  play one through, and choose which ones a room may use. See below.
- **Mini player.** Swipe down on the video (or press `i`, or Home) and the film
  shrinks to the corner and keeps playing while you browse the home page.
- **Library with Convert:** **Library** lists everything in the movies folder,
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
pnpm install
pnpm build              # the web app the server serves
cp .env.schema .env      # then fill in MOVIES_DIR and anything else you need
pnpm start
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

Each room also has rules of its own, on its page (its ⋮ on Home) under *What
this room can do*: calls, chat, how many people it holds and how many are on a
call. They only narrow the switches above. On the hosted Sang whoever made the
room and the admin change them; on the PC, anyone who may open the room.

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
- On the hosted Sang and the new page, only a few minutes are kept ahead
  instead when Data Saver is on, the connection is very slow or the film
  doesn't fit. Films saved this way go after 7 days unwatched (a switch in
  Settings and Downloads); one downloaded by hand, or marked **Keep on this
  device**, stays until its owner deletes it (`apps/web/src/lib/tidy.ts`).
- On the old page, saved films stay on the device until the viewer deletes them. Only when a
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

**A whole Drive folder** can go in a playlist: share the folder as **Anyone with
the link**, then in the **Library** press **Add link**
and paste its link (`drive.google.com/drive/folders/…`). Films in its
folders count too (three levels deep), and shows are grouped by season the
same way as on the PC. Sang lists the folder with the same API key, keeps the
list, and looks again every half hour or when you press **Refresh**.

**MKVs (and other files that aren't MP4 or WebM) on Drive** play too, with no
help from the PC, which may be off. Each device reads the start of the file
from Drive and asks its own browser whether it plays it as it is (Chrome
plays an MKV with H.264 and AAC, for example). If not, the device downloads
the file from Drive and makes an MP4 of it itself, with
[mediabunny](https://mediabunny.dev) (MPL-2.0): the video is copied, never
encoded again, and sound the browser can't play (AC-3, E-AC-3, DTS) becomes
AAC or Opus. The video shows how far along it is ("Downloading… 40%", then
"Making an MP4… 70%"), and the room waits, telling the others who it's
waiting for and how far along they are. The MP4 stays on the device (the last
three films), so playing it again is instant. Video a device can't play at
all (HEVC on most computers) still won't play there; its banner says so,
and the room goes on without it.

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

## Library and playlists

The **Library** has every video you have, set out the way YouTube does it:

- **History:** what you were watching, with your place in each.
- **Playlists:** lists of videos. **Downloads**, what's kept on this device, is
  the first of them.
- **Videos:** every link you've played or added, and on the hosted Sang every
  YouTube or Drive video you've watched, once each, in a playlist or not.
  Newest first, or by name; **Not in a playlist** narrows it to the rest.

Give a video a name when you add or play its link, or later with ⋮, **Rename**.
Empty, it keeps the name it came with. **Hold a video** to pick it, tap the
others, then mark them all as watched, save them to a playlist or delete them.

A playlist is one of two kinds:

- **Your own** holds videos from anywhere (Drive, YouTube, links and, on the
  PC, its films), up to 500, in your order. **Save all to a playlist** copies
  one playlist's videos into another.
- **An imported one** shows what's in its source: add the link of a shared
  Drive folder or a YouTube playlist, or a PC folder, and it follows it.
  Nothing is added to it or taken out here; rename, share, refresh or delete
  it, or save any of its videos to a playlist of your own.
- **A zip link** (hosted Sang): paste a link that ends in `.zip` and it becomes
  an imported playlist of the videos inside, in episode order. Sang reads the
  zip's list of files from its end, then copies the whole zip into its storage
  (up to `SANG_ZIP_GB`, 20) and unpacks it there: every video becomes a copy of
  its own (MKVs made into MP4s), and once all are made the zip is deleted. Until
  a video's copy is ready it plays out of the zip or its link, which has to allow
  partial downloads. The copies stay as long as a playlist follows the zip, and
  are never cleared to make room. If some video couldn't be copied, the zip stays.

A long YouTube playlist (up to 1,000 videos) needs the **YouTube Data API v3**
switched on in the Google Cloud project of `SANG_DRIVE_KEY`, and ticked in that
key's API restrictions if it has any; or a key of its own, `SANG_YOUTUBE_KEY`,
which stays on the server. Without it only 15 of its videos show, and the page
says so. Private lists, Watch later and Mixes can't be read.

A download shows its progress as a ring; tap it to pause, and again to carry on.

Each video has a **⋮** menu: **Save to playlist** (tick as many as you like, or
make a new one), Download, and the ways to remove it. Taking a video out of a
playlist, deleting the playlist, or clearing it from History leaves it in the
Library. **Remove from Library** takes it out of all of them.

A playlist's page has **Play all** and **Shuffle** (the rest becomes the queue,
at most 50), and in your own you drag a video by its handle to move it. Its ⋮
menu renames it, adds a link, or deletes it; the films themselves are never
touched. On first start, the PC's Sang makes one playlist per folder it
already had ("Films" for the movies folder).

The PC's Sang has no accounts, so its playlists belong to the PC, and each
device keeps its own list of single videos.

Each room can use some playlists only. On the PC, a room with none chosen uses
all of them, and a film from another playlist can't be played in it. (The API
and the settings file still call a playlist a library, its old name.)

Anyone on the PC or the tailnet can
manage playlists; visitors from the internet can only browse. The PC's Sang
has no accounts, so nothing there is private to one person: a room's password
is what keeps others out of it. (The hosted Sang has private, unlisted and
public instead: see [Host it on Cloudflare](#host-it-on-cloudflare-optional).)

### PC folders

The Library can use the movies folder (`MOVIES_DIR`), the converted copies
(`SANG_DIR`) and any other folder the owner adds **on the PC**:

```sh
sang folder add ~/Videos/Shorts      # or: sang folder pick (a folder chooser)
sang folder remove shorts
```

or **Add a folder** in the Omarchy plugin, or a path typed in **New library**
in a browser on the PC itself. A page opened from another device can't
browse the PC or add a folder, and the server serves only video files inside these folders:
anything else, a `..` in a path, or a folder that isn't listed gets a 404.
Folders can't overlap, and the whole disk, the home folder and system
folders can't be added. Removing a folder takes it out of the library
without touching its files.

## Convert MKV (or anything else) to browser-friendly MP4

The easy way: open **Library** (at the top of a room, or under the film), and press **Convert** next to the file.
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

## Watch solo, then with others

Tap a video anywhere and it plays for you alone, with no room; from a playlist,
the rest of it is the queue. The room icon under the video carries on in a room
you have or a new one, from the same second and with the same queue. With a room
open in the mini player, tapping a video asks: add it to that room's queue, play
it there for everyone, or watch it solo.

## The queue

A queue is what plays after this video. It belongs to the room and goes away
with it; a playlist is what you keep. With nothing queued, no queue shows. With
one, a **Next** line above the chat opens it over the chat, and in fullscreen a
button beside the chat's does. Drag a video by its handle to move it, swipe it
sideways to take it out (of the queue only), or tap it to play it now. Starting a
playlist replaces the queue; adding one video puts it at the end. **Save** keeps
the video playing and its queue as a playlist in your own Library.

## Rooms and passwords

**Rooms** (`/rooms`, in the bar at the bottom of a phone and in the side menu, and **See all** on the home
page) lists every room with how many people are inside and
whether it has a password. **New room** asks for a name and an optional
password. A room's **⋮** opens its own page: rename it, choose how many people it
holds, what it shares, or delete it. Each room has a plain link, `/r/<name>` (for example
`https://<machine>.<tailnet>.ts.net/r/movie-night`): send it to whoever
should join. The first run makes one room, "Movie night".

- Each room has its own film, position, speed, chat and voice chat.
- **Size:** a new room holds four people. Choose any number from two up to
  what Sang allows, when you make it or on its page. Someone whose connection drops keeps their place for 30 seconds. Lowering
  it sends nobody out.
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
track, and fit or fill. The lock beside the gear ignores touches until you tap
Unlock. While the speed isn't normal it shows beside the time; tap it to go back.

**Audio track** is yours alone: each person in a room can listen in another
language. It lists the languages inside the film's own file (Drive, a link or a
converted copy) and any files next to it on the PC.

Extra tracks are files next to the video: `Film.vtt` and `Film.<name>.vtt`
are subtitles (a `WEBVTT English` first line names `Film.vtt`), and
`Film.<name>.m4a` is another language to listen in, played in step with the
video. Converting an MKV writes all of these from its own tracks.

## Look and your settings

The home page is a grid of cards: rooms first (a LIVE badge says who's in
one), then Continue watching (with how far you got), films and shows (one
card per show, opening the next episode). The chips along the top and the
side menu narrow it to one kind or one library folder; the search box finds
films and rooms as you type. On a phone the side menu is a drawer and the
search opens over the bar.

A room looks like a video page: the film on top, its title, room and the
people watching below it, and the live chat beside it on a wide screen (under
it on a phone held upright). **Cinema** (`t`) makes the film the full width
and dims the rest while it plays. In the dark theme there's soft white light
in the blank bars beside a film, or around the player when it has none.

The controls show when you move the mouse or tap the film and fade after
three seconds; they stay while you're using one of them or a menu is open.
Paused, a tap beside the play button puts them away for a clean frame, and
another brings them back.

**Your settings** (the gear at the top, or *Your settings* in the player's
gear) are kept on each device:

- **Theme:** System (follows the device), Light or Dark. The player itself
  is always dark.
- **Chat pop-ups:** new messages show over the film while the chat is put away.
- **Reactions:** show the emoji others send, or not.
- **Cinema mode** on or off.
- **Lower the film while people talk**, to half its volume (off unless you turn it on).

Sang follows the device's *reduce motion* and *more contrast* settings.

## Calls

The green **call button** in the film's controls, beside the queue, starts a call in
the room, or joins the one that's going (it shows how many are in it). It turns red while you're in the
call; pressing it then leaves. You join with your mic and camera the way you last
left them on that device; the first time, the mic is on and the camera off. The
server turns away whoever comes once the call is full (`callMax`).

Everyone in the call shows as a round bubble floating over the film, in the
normal view, in landscape and in fullscreen. The bubbles start in a row at
the film's top right; drag one anywhere on the screen. Over the film they
dim so the film shows through, and brighten under the pointer or while you
drag. Someone with their camera off shows as their picture. Sang remembers where you
put each bubble and how big it is, on this device. They stay in place over the
whole app while the film is in the mini player.

Tap a bubble for its buttons. The bottom right corner drags it bigger or smaller.
On your own, the mic and the camera go on and off by themselves; with both off
you're still in the call and hear everyone. On anyone else's, the same two turn
their mic or camera off for everyone, and a muted person's ring changes colour a
little. Anyone in the call can do it; only that person can turn theirs back on.

**Hold to talk:** while you're muted, press and hold your own bubble with a still
finger. It glows while your mic is on; let go and it's off again.

**Not hearing the call:** press and hold the sound button in the film's controls.
Only you stop hearing it, nobody is told, and holding again brings it back. A tap
is the film's sound, as always.

A green ring shows who is talking. If you turn on *Lower the film while people
talk*, the film drops to half its volume while someone else talks.
Headphones keep the film's sound out of your mic.

**Noise cancelling** (Settings → Sound in calls) has three choices. **Clear
Voice** is Sang's own: [RNNoise](https://github.com/xiph/rnnoise) runs on the
device, and the voice stays at an even level. **Standard** is the browser's.
**Original Sound** changes nothing. On a phone, the browser's own mic effects
switch the whole phone to its call sound, and the film with it. So with
headphones, the film stays crisp on Clear Voice or Original Sound with *Wired
headphones mode* or *Keep Bluetooth stereo* turned on.

Sound and pictures go straight between your devices over WebRTC; the server only
passes along the setup messages.

Reactions rise in lanes on the film's right and skip any lane a bubble sits
in, so they never run across a face.

Cameras are kept small (about 320x240 at 15 frames a second). A device with
no camera, or no mic, joins without it.

Like voice chat, pictures and sound go straight between the browsers (WebRTC);
Sang's server only passes the setup messages between people in the call. The
film keeps its sync as usual.

## Keyboard

The same keys as YouTube, where it has one:

| Key                    | Does                                   |
| ---------------------- | -------------------------------------- |
| `Space` / `k`          | Play / pause (for everyone)            |
| `j` / `l`              | Back / forward 10 s                    |
| `←` / `→`              | Back / forward 5 s                     |
| `↑` / `↓`              | Volume up / down (just you)            |
| `0` to `9`             | Jump to 0% to 90% of the film          |
| `Home` / `End`         | Jump to the start / end                |
| `<` / `>`              | Slower / faster (for everyone)         |
| `m`                    | Mute the film (just you)               |
| `f`                    | Fullscreen                             |
| `t`                    | Cinema mode                            |
| `i`                    | Mini player (keeps playing while you browse) |
| `p`                    | Picture in picture                     |
| `c`                    | Captions on / off                      |
| `Shift C`              | Show or put away the chat              |
| `r`                    | Reactions bar (open / close)           |
| `Shift 1` to `Shift 8` | Send one of your reactions             |
| `v` (hold)             | Talk, in push to talk                  |
| `Shift M`              | Your mic on / off (voice or call)      |
| `/`                    | Search                                 |
| `?`                    | This list                              |

Volume, mute, captions and audio track are yours alone; play, seek and speed
are shared.

The layout follows how the screen is held, not its width. Held upright
(portrait), the chat sits under the video; held sideways (landscape), it is a
column beside it. Turning the phone switches between the two at any time, in
fullscreen or not. In fullscreen the chat button (an outline when the chat is
hidden, filled white when it shows) puts it away so the film takes the whole
screen. Sideways in fullscreen, swipe the chat right from its left
edge to close it.

Held upright, swipe down on the title or the buttons under the video for
fullscreen without turning the phone: only the video, in the middle. The chat
slides up from the bottom, with the video above it, below the camera cutout; pull
its top edge down to close it. Swiping down on the video itself still makes it
the mini player.

On a phone held sideways, a normal keyboard covers half the film. The small
**i** at the top right of the chat shows, in four pictures, how to make the
keyboard float and fit it over the chat instead. **Show me where** marks the
spot on the chat itself while you drag the keyboard into it. A web page can't
turn floating mode on, so that part is yours to do.

Notes that pop up (the banner over the video, Undo in the library, the home
page's note) all go away with their × or a swipe sideways or up. A dismissed
banner stays away until something new happens; the soft ones (offline,
rejoin) also fade with the controls.

## Play on a TV

On the hosted Sang, in Chrome on a computer or an Android phone, the cast button
at the top of the video (or **Play on a TV** in its settings) sends the film to a
Chromecast or a TV with Google Cast in it, on the same Wi-Fi. Your device stays
the remote, with the chat and the call, and is still the one in the room: the TV
starts, pauses and jumps with everyone, and the room waits while it loads. The
TV's own remote pauses the room too. **Play here** brings the film back.

| Film | On a TV |
| --- | --- |
| Google Drive (MP4) | Yes. It passes through Sang and nothing of it is kept |
| A copy in Sang, or a film from a zip | Yes |
| An `https` link to an MP4, WebM or HLS stream | Yes, if its site lets the TV in |
| An MKV with no copy | Tried as it is: some TVs play it. If not, it plays on your device |
| YouTube, a film shared from a device, the PC's Sang | No |

Captions and the choice of audio track stay on your device. Keep Sang open on it:
if the phone sleeps, the TV plays on but no longer hears the room. The TV can't
sign in, so Sang gives it a link to that one film, good for a day and only while
you may play the film yourself. Google's cast script comes from `gstatic.com`.

## Mini player

Swipe down on the video, press `i`, or click Home or the Sang logo: the film
shrinks to a small player in the corner (a strip along the bottom on a
phone) and keeps playing, in sync, while you browse the home page. The home
page there shows this room's libraries; pick a film and it plays in the
room. Tap the mini player or Back to bring the room back;
its × leaves the room.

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
straight from its source, so no video passes through Cloudflare, unless you
turn on [copies](#copies-of-films-that-wont-play). Rooms keep going with your
PC off.

- **Accounts:** a username and password (PBKDF2), a 30-day session cookie, no
  email. The first account is the admin and needs the setup code
  (`SANG_SETUP_CODE`). After that, sign-ups are closed unless `SANG_SIGNUPS`
  is `open`.
- **Sign-in links:** in the Admin console, a person's ⋮ → **Copy sign-in link**
  makes a link that signs them in without their password. It works once, for 24
  hours; **Sign out everywhere** also stops the ones not used yet. There's none
  for an admin's account. Send it only to them: whoever opens it first gets in.
- **Who sees what:** every room, playlist and video is **private** (only
  you, and for a room the people you add), **unlisted** (anyone with an account and its link; it's listed only for
  people who have opened it) or **public** (listed for every account). New
  rooms are unlisted, new playlists and videos private. Only the owner changes
  it, and the Worker enforces it, for the admin too: the admin page shows
  other people's unlisted and private rooms only as "Unlisted room" or
  "Private room", with whose it is, how many are in it and a Close button.
  Making a room private sends everyone else in it out.
- **Adding people to a room:** its owner adds them by username on the room's
  page (**People added**). They can then open it even when it's private, and
  it's on their Home. Taking someone off a private room sends them out at once.
  The room's limit on people still counts.
- **Links that stop working:** a video that doesn't open two times in a row is
  marked in the Library (**Link may have expired**), so you can take it out. Sang
  never does that by itself, and the note goes when it plays again.
- **Blocking people from a room:** its owner, or the admin, blocks a username on
  the room's page (**People blocked**). A blocked person is out at once and
  can't open the room, even when it's public or they were added, until they're
  unblocked. It goes by account.
- **Sharing a playlist with a room:** a room's owner picks the playlists it
  shares (the room's menu → **Playlists shared here**). People in the room
  can pick from them there, private ones included, and see them nowhere else.
  With none picked, each person sees only their own. A video in a playlist is
  seen by whoever sees the playlist. Playing a link in a room puts it in the
  Library of whoever played it, and shows the others nothing of that Library.
- **What it can't do:** a film plays straight from Drive, YouTube or its own
  link, so someone who has already been shown it may still open it there.
- **Switches:** `SANG_SWITCHES` (JSON, e.g. `{"videoCalls":false}`), the same
  ones as on the PC. Uploads are always off.
- **The Library** holds links only: Drive folders and videos, YouTube videos and
  video links. Anyone signed in can make a playlist; only its maker, or the
  admin if the admin can see it, can change it.

To run your own:

```sh
npx wrangler login
npx wrangler d1 create sang                  # put its id in .env as SANG_D1_ID
echo 'SANG_WORKER_DOMAIN=sang.example.com' >> .env   # a domain on your Cloudflare account
pnpm worker:deploy                           # builds, migrates D1, deploys
npx wrangler secret put SANG_SETUP_CODE -c worker/wrangler.jsonc
npx wrangler secret put SANG_DRIVE_KEY -c worker/wrangler.jsonc   # optional, for Drive links
npx wrangler secret put SANG_YOUTUBE_KEY -c worker/wrangler.jsonc # optional, a separate key for YouTube playlists
npx wrangler secret put TURN_KEY_ID -c worker/wrangler.jsonc        # optional: a relay for calls on a VPN (Cloudflare Realtime TURN key)
npx wrangler secret put TURN_KEY_API_TOKEN -c worker/wrangler.jsonc # optional, with TURN_KEY_ID
```

`pnpm worker:build` writes `worker/wrangler.jsonc` from
[`worker/wrangler.example.jsonc`](worker/wrangler.example.jsonc) and your
`.env`, so the domain and Cloudflare ids stay out of the repository. For Drive
links, add `https://<your domain>/*` to the API key's website restrictions.
`pnpm worker:dev` runs it locally (put `SANG_SETUP_CODE=…` in
`worker/.dev.vars`).

### Copies of films that won't play

With an R2 bucket, the hosted Sang can copy a film into storage of its own and
play it from there. It's the last resort: a film plays straight from its link for
as long as that works, and opening, browsing or queueing one never copies it.

- **When:** someone's player can't play the link (the site blocks it, it opens
  only once, or it's an MKV the browser can't read), or someone picks **Save in
  Sang**: under **Save** beside the title while it plays, or in its ⋮ menu. A Drive video is never copied by itself: it plays
  from Google for everyone, and a device that can't read it converts it itself.
  The whole room moves to the copy when it's ready.
- **Streams in pieces (.m3u8):** saved only when someone picks it, as one MP4 of
  the best picture on offer. A live stream, or one locked by its site, can't be.
- **YouTube:** never saved.
- **MKV:** becomes one MP4 with every audio track. The picture isn't encoded
  again (unless the admin shrinks it); only sound browsers can't play (Dolby, DTS) is. A picture they can't
  play stays unplayable.
- **How long:** a day, or a week for people the admin trusts (Admin console → a
  person's ⋮ → **Trust**). The same film added twice is one copy.
- **A link that stops partway:** under ten minutes of film is cleared. More than
  that stays playable, and a new link to the same file finishes it.
- **Space:** `SANG_COPIES_GB`, 100 unless set. Past half of it the oldest copies
  of people not trusted go first, past 80% trusted people's too, and when it's
  full no new copies are made. A copy kept for 30 days or forever, or being
  watched, is never cleared to make room.
- **Admin console → Storage:** every copy with its size, age and who added it;
  keep, delete, take it out of everyone else's Library, and **Clean up now**,
  which shows what would go before it goes. Someone else's private film shows
  only as "Private film".
- **Shrink:** in Admin console → Storage, under a finished film's ⋮. Pick 1080p, 720p
  or 480p, and it's made as small as it goes while still looking good: in AV1, about
  half of what H.264 takes, which older iPhones and some TVs can't play. **720p for
  every device** is H.264. A film over 2 GB can also be made to fit in 3 GB or 2 GB
  (H.264, 1080p at most). Every audio track stays. It's done on a bigger container,
  which can take an hour or more. **Keep both**
  makes a second copy; **Replace** plays from the old file until the new one is
  whole, and then deletes the old one.
- **Save to device as a file:** once a copy is ready, in the film's ⋮ menu. A
  film in Downloads can be saved as a file too, without using data; it takes the
  space twice until you delete the one in Sang.

It costs what R2 storage costs ($0.015 for each GB a month past the first 10 GB,
in December 2026). The converter (`converter/`) is a Cloudflare Container that runs
only while it makes an MP4, so it needs the Workers Paid plan, and Docker running
where you deploy:

```sh
npx wrangler r2 bucket create sang-films
npx wrangler r2 bucket lifecycle add sang-films half-uploads --abort-multipart-days 1
echo 'SANG_R2_BUCKET=sang-films' >> .env
pnpm worker:deploy
```

The deploy token of the GitHub workflow then also needs **Containers: Edit**.

**Versions** are dates: `2026.12.23` is what went live that day (India's time),
and `2026.12.23.2` the second one that day. Your picture at the top right shows
the one you are using, under Sign out, and `/version.json` says it too. Every
deploy names itself, going by what the site ran before.

## Tests

```sh
pnpm test
```

Covers the movie list, range requests and ETags, path safety, the password
and who it asks, the switches and kick, libraries (Drive folders against a stand-in API, hiding, a room's
libraries), the remuxer's files and who's getting a film ready, one-click play, Drive links, the hosted Worker against SQLite (with who may see each room, library and item), the play / pause /
seek / hold / waiting / chat / reaction messages between two clients, and
video links: Referer handling, expired links, HLS playlist rewriting, the
proxy's host limits and the Android share target.

## License

MIT: see [LICENSE](LICENSE).

Noise cancelling uses [RNNoise](https://github.com/xiph/rnnoise) (BSD-3-Clause), as built for the web by
[Jitsi](https://github.com/jitsi/rnnoise-wasm) (Apache-2.0).
