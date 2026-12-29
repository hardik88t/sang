# Films kept in Sang

A film plays from its own link. When someone taps **Keep a copy**, Sang copies it into its own bucket, and from then on it
plays from there, for everyone who may see it, also when the link stops. Nothing is copied by itself.

## Who does what

| Where | What |
| --- | --- |
| `packages/film-jobs` | every rule of the work: what to do with which file, going on after a break, what may be cleared |
| `apps/server/src/kept/FilmJob.ts` | one Durable Object for each piece of work. Its alarm keeps it going |
| `kept/book.ts` | what the work needs from the database: places, space, the same film twice, the finished film |
| `kept/space.ts` | the 50 GB, what goes when, deleting |
| `kept/chores.ts` | every ten minutes: what mustn't depend on anybody having Sang open |
| `kept/shelf.ts`, `kept/libraries.ts` | the admin's Storage page: every film, how long it stays, whose it is |
| `kept/clean.ts` | cleaning up: what goes, and files in the bucket that nobody knows |
| `films/address.ts` | the address of a kept film, checked at every request |

## Tables

- `kept`: a film Sang has, or is getting. `videos.kept_id` points to it, so two links to one film share it.
- `film_jobs`: what each piece of work last said of itself. The truth is in its Durable Object; this is for lists.
- `leaving`: files to erase, and when. A trigger puts a film's folder here when its row goes, whoever deleted it.

## The rules

- **50 GB and not a byte more.** `kept.bytes` is what a film has or was promised, and `leaving.bytes` what isn't erased yet.
  Space is taken in one statement that counts both, so two films can't be promised the same. A film that turns out bigger
  than its site said asks again before it goes on. More than 50 GB costs more: only the owner says so.
- A film stays a day, or a week for people the admin trusts. From half full on the oldest go first, never one that is
  being watched or made, and nothing goes for a film that wouldn't fit anyway.
- A film is 20 GB at most. All films together of people the admin doesn't trust fill four fifths of the space at most, and
  they never push out a trusted person's.
- **Clean up** deletes films whose time is over, copies that didn't work, the second of two alike (whoever had it plays the
  one that stays), copies nobody has in their Library, and files no film knows. It runs by itself at night. The page says
  first what goes and how much comes back, and deletes nothing that wasn't on that list.
- The admin sees that a private film is there, whose it is and how big, never what it is. They can delete it, not take it.
- The bucket belongs to this Sang alone. Today's Sang deletes every file in its bucket that its own database doesn't know.
- `version` names the bytes of a film. An untouched copy keeps the version of the original, so nobody loads it again; a
  changed one gets a new version, and rooms go on with it at the same second.
- An address that is out of date gets 410, and the page asks for a new one.
