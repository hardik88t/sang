# Films kept in Sang

A film plays from its own link. When someone taps **Keep a copy**, Sang copies it into its own bucket, and from then on it
plays from there, for everyone who may see it, also when the link stops. Nothing is copied by itself.

## Who does what

| Where | What |
| --- | --- |
| `packages/film-jobs` | every rule of the work: what to do with which file, going on after a break, what may be cleared |
| `apps/server/src/kept/FilmJob.ts` | one Durable Object for each piece of work. Its alarm keeps it going |
| `kept/hold.ts` | a link that may open only once: held open for a few minutes, so a copy can come from that one opening |
| `kept/converter.ts` | the container with ffmpeg (`apps/converter`): starts it, as big as the work needs, and stops it |
| `kept/ConverterBucket.ts` | the bucket as the converter sees it: the files of its own job, and nothing else |
| `kept/hours.ts` | how long the converter may work in a month |
| `kept/shrink.ts` | making a film smaller: what suits it, what it takes of the month, one film or two |
| `kept/extras.ts` | captions and the picture that came with a film |
| `kept/book.ts` | what the work needs from the database: places, space, the same film twice, the finished film |
| `kept/space.ts` | the 50 GB, what goes when, deleting |
| `kept/line.ts` | how much is made at once, and who is next |
| `kept/chores.ts` | every ten minutes: what mustn't depend on anybody having Sang open |
| `kept/shelf.ts`, `kept/libraries.ts` | the admin's Storage page: every film, how long it stays, whose it is |
| `kept/clean.ts` | cleaning up: what goes, and files in the bucket that nobody knows |
| `films/address.ts` | the address of a kept film, checked at every request |

A playlist's **Keep copies in Sang** asks for each of its films in turn (`kept/keepAll.ts`). A zip is a playlist too: each
of its films is copied straight out of it, and nothing copies the zip itself. From then on they play without it.

## Tables

- `kept`: a film Sang has, or is getting. `videos.kept_id` points to it, so two links to one film share it.
- `film_jobs`: what each piece of work last said of itself. The truth is in its Durable Object; this is for lists.
- `converter_time`: how many seconds of processor time each month took.
- `leaving`: files to erase, and when. A trigger puts a film's folder here when its row goes, whoever deleted it.

## The rules

- **50 GB and not a byte more.** `kept.bytes` is what a film has or was promised, `leaving.bytes` what isn't erased yet,
  and `sounds.bytes` the sound tracks people brought. Space is taken in one statement that counts all three, so two films
  can't be promised the same. A film that turns out bigger than its site said asks again before it goes on. More than
  50 GB costs more: only the owner says so.
- A film stays a day, or a week for people the admin trusts, or as long as the admin says. From half full on the oldest of
  people they don't trust go first, and from four fifths on the oldest of anyone, for a trusted person's film. Never one
  that is being watched or made, or that the admin said stays, and nothing goes for a film that wouldn't fit anyway.
- **Six copies at once**, two for one person unless they're the admin, and three films being made smaller. The rest wait in
  line, and the video's page says so.
- A film is 20 GB at most. All films together of people the admin doesn't trust fill four fifths of the space at most, and
  they never push out a trusted person's.
- **Clean up** deletes films whose time is over, copies that didn't work, the second of two alike (whoever had it plays the
  one that stays), copies nobody has in their Library, and files no film knows. It runs by itself at night. The page says
  first what goes and how much comes back, and deletes nothing that wasn't on that list.
- The admin sees that a private film is there, whose it is and how big, never what it is. They can delete it, not take it.
- Files that no film knows go only where `SWEEPS` is "yes": in a bucket that holds nothing but this database's films. Two
  Sangs share one from the switch on (docs/switch.md), and there each would delete what it doesn't know.
- `version` names the bytes of a film. An untouched copy keeps the version of the original, so nobody loads it again; a
  changed one gets a new version, and rooms go on with it at the same second.
- **A link that stops partway** leaves what came, as a film of its own, when that's ten minutes or more (`part`). It plays
  only once the link doesn't: until then the whole film is there. **Carry on** asks the same link again, and a new link to
  the same film brings only the rest, whoever adds it: it's known by its size and first bytes, and compared where the two
  meet. This needs the converter, which makes what came playable.
- **A link that may open only once** is one whose site sends the whole file and no part of it. Whoever adds it is asked
  whether Sang should keep a copy. For four minutes a `FilmJob` holds the connection it was looked at with, and takes a
  little of it now and then so the site doesn't hang up. The copy then comes from that connection. When nobody taps, Sang
  lets go of it, and nothing was kept.
- **Some sites change their mind**: they say that they send parts, and now and then answer with the whole file. Such a site
  is asked again at once (`packages/film-jobs/src/site.ts`), a copy then waits a little longer each time, and its link isn't
  taken for one that opens only once.
- **When a film doesn't play on a device**, because of its kind or because its site turns pages away, the player itself
  offers the copy (`features/kept/followCopy.ts` in the web app). Whoever sees the film may ask for it, and it goes on by
  itself for all who waited.
- An address that is out of date gets 410, and the page asks for a new one.

## Sound tracks people bring

Another language for a video, also for a YouTube one, whose picture is never copied. The file comes from someone's device in
pieces, `library/sounds.ts` has the rules, and the player plays it beside the muted film.

- They take of the same space and never push it over its limit: up to 300 MB each, 20 for a video, 2 GB for a person and
  10 GB for everybody, because they never go by themselves.
- A track belongs to a video in someone's Library and goes with it. Whoever they share the video with hears it, and so does
  a room they put it on in. What was only shared with them isn't theirs to pass on, so a room doesn't get it.
- On a device several people use, each hears without a connection what was theirs to hear, and no one else's.
- What a file is goes by its first bytes, never by its name, and it's sent as that and as nothing else.
- One that nothing more came of for half an hour goes. Until then, sending goes on where it stopped.
- Its address says the same name each time, so a device that saves the film with its tracks loads each of them once.

## Converting

A film that not every browser plays, such as an MKV, one with DTS or AC-3 sound, or a stream in pieces, becomes one MP4
with every sound track. Its captions come out as files of their own. The picture is only made again when nothing plays it.

- The converter is a container that belongs to the Durable Object of one job, and stops with it. It works on one task at a
  time, and reads and writes the bucket in parts, so a film never has to fit on its disk.
- **It is never bigger than today's Sang's**: 1 processor for copying things over, 4 or 8 for making pictures. A bigger one
  costs more, so the owner says so first.
- **The month has a limit**, `HOURS.month` in `kept/hours.ts`: 40 hours of one processor. About 6 are in Cloudflare's plan
  and an hour more costs $0.07, so that's $3 a month at most. More is for the owner to say. Four fifths are for making
  pictures, the rest for quick work. When it's used up, the converter stops, films are kept as they come, and the video's
  page and Storage say so. The first of the month starts anew.
- Films come from strangers, and so does what ffmpeg reads. That's why the container has no internet and no keys: all it
  reaches is `ConverterBucket`, which reads the film it works on and changes only what this job made.
- The deploy finds its image by what's in it, and builds it only when that changed or a new month began, for the fixes of
  ffmpeg and Node: `apps/server/scripts/converter-image.ts`.
- There is no converter in development. To try it on a machine with Docker, build `apps/converter/Dockerfile` from the top
  folder, and put `containers` (see `scripts/config.ts`) and `"CONVERTER": "yes"` in a copy of `wrangler.jsonc`.

### Shrink

The admin can make a kept film smaller, from its menu on the Storage page.

- The sheet offers what suits the film (never higher than it is) and says how much converting each one takes, by `effortOf`
  in `packages/film-jobs`. What needs more than the month has left isn't offered.
- **Replace it**: the large film plays until the small one is whole. Then one statement changes the film's `file` and
  `version`, rooms go on with it, and the old files are erased ten minutes later, by `leaving`. If the work stops or fails,
  nothing about the film has changed.
- **Keep both**: the small one is a film of its own, in the Library of the admin who asked. It has no link, so its video has
  the kind `sang` and the id in `kept` as its `ref`. Deleting the film takes that video out of Libraries and rooms, because
  nothing could play it any more.
- A film that is private to somebody else can be made smaller in its place, but not into a second one: the admin may not see
  what it is.
- Nothing else is made of a film while it's being made smaller. One that comes out larger is thrown away (`no_smaller`).
