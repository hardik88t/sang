# Sign-in, limits and links

Owner: the sign-in thread. Code: `apps/server/src/{auth,limits,access,admin,bring}`, `packages/safe-url`,
`packages/protocol/src/http/{auth,admin}.ts`.

## Who gets in

- **By invite.** The admin makes a link, `/invite#word`. It works once, for 24 hours. With the switch `signUps` on, nobody
  needs one.
- **From the Sang before this one.** When the Worker has `LIVE` and `LIVE_SITE`, a name nobody has here yet is asked
  there. If the password is right there, the account is made here with the same name, password and role. That site is only
  asked, never changed. Someone who has an account here is never asked for there again at a sign-in.
- **By a sign-in link** the admin makes, `/signin#word`: once, 24 hours, never for an admin's account. For 15 minutes it
  also lets them set a new password without the old one.
- **The first account** on a Sang without `LIVE` needs `SETUP_CODE`, and is the admin's.
- `DEV_SIGN_IN=yes` lets a name in without a password, on a developer's machine and in tests. The live site never has it.

The word of a link stands after the `#`, so it is in no address a server or a log sees. The page sends it in the body of
`POST /api/links/look`, which says what the link is for without using it up, and then to `signUp` or `signInByLink`.

### Bringing their things over

After that first sign-in, `bring/` reads their Library, playlists and places there, in the background, and
`library/bring.ts` puts them here. Private things arrive private, links get new keys, and doing it again only adds what is
missing. `users.bringing` says how it went, `users.stayed` what couldn't come: playlists of a zip (that site doesn't say
which zip), films that are only in its own storage, folders that didn't open. The account page shows both and can do it
again, with the password from there: `POST /api/account/bring`.

`bring/things.ts` reads that site's answers as an outsider would: what doesn't look as expected is left out. Never ask it
for `/api/rooms`: reading that list also clears old rooms away there. Rooms aren't brought.

## Sessions

The cookie is `__Host-sang` (`sang` on plain http at home). The database has only its SHA-256. A session ends 60 days after
it was last used, and a year after it began. Its `id` is not a secret: sockets carry it, and people see their own list.

To end one: take it out of the database, then `closeSockets(env, who, session)` closes what it has open, in rooms too.

What a page knows ends with the session it was for (`apps/web/src/app/whoIsHere.ts`). Whoever signs in or out calls
`forgetEverything()`: the room, the film they watch alone, the answers in the page and in the service worker. The other tabs
of that browser, and a page whose session was ended somewhere else, forget the same and load again. A request that ends its
own page's session has the `mutationKey` `LEAVING`, so that the page can finish first, as with deleting their films.

The pages are in `apps/web/src/features/auth`: `/signin`, `/invite`. On a developer's machine a name without a password is
enough.

## Who may do what

`apps/server/src/access/rules.ts` is the whole rule, for rooms, playlists and films. Someone is the `owner`, a `manager` (the
admin), a `guest`, or nothing: then the thing isn't there for them (`gone()`), and the answer doesn't say why.

| | Who |
| --- | --- |
| open it | `public`: everyone. `unlisted`: whoever has its link, and those who opened it once. `private`: its owner, and people added to the room |
| name and rules, remove it, send someone out, block | the owner, and the admin where they may open it |
| its level, its link, who is added, a room's playlists | the owner alone |

- A room is only ever named by its link. A playlist or a film needs its share key as well.
- Someone who is blocked in a room sees nothing of it, the admin included.
- The admin doesn't see private things. Their pages show what everyone's show.
- A playlist chosen for a room counts while the room's owner may open it themselves.
- A film that is on or next in a room is open to everyone in it, while whoever brought it there may open it themselves.
  Keys aren't secret, so naming a film proves nothing: `filmFor` (`films/open.ts`) asks the room who brought it.
- Ask `may(kind, role, action)` or `must(...)`. A list uses `onTheirPages(...)`, the same rule as a `WHERE`.
- Changing the rule means changing `test/access/rules.test.ts` too: it holds the rule once more, by person.

## The admin

`auth: 'admin'` in the contract; the code is in `apps/server/src/admin`. People, invites, sign-in links, the site's switches,
every room, and a log of what admins did (90 days).

- Nobody changes their own role or deletes their own account there, so there is always an admin left.
- A room that isn't on the admin's own pages says only whose it is, its level and how many are inside. Its name isn't
  in the log either. The admin can close it.
- `readSettings(db)` gives the site's switches. A change reaches the rooms in use at once, the others when someone comes in.
- `admin/sources.ts` says where videos may come from, and what Google makes of `DRIVE_KEY`. It asks for a file that isn't
  there, from the site's own address, once in three minutes however many look (the turn is a row in `settings`). What
  Google answers is read in `packages/library/src/key.ts`; the page has the words. The key is in none of it. A key that
  works here can still be turned away on one phone's network: the player says so there.
- Deleting an account ends its sessions, closes what it has open, deletes its rooms, then its row and all that is tied to
  it. What an area keeps outside the database is deleted in `admin/remove.ts`.

## Limits

- `limit` in the contract is counted by Cloudflare, per minute and roughly (`limits/index.ts`, numbers also in
  `wrangler.jsonc`). One call that does the work of many says so: `checkLimit(env, 'lookup', request, viewer, links.length)`.
- Password tries are counted exactly, in the database (`limits/attempts.ts`): five per name and address, then a wait that
  doubles and really ends when it says. A whole IPv6 `/64` counts as one address.

## Links people add

`@sang/safe-url` says which links our machines may open. `checkLink(text)` before the first request, `checkRedirect(from,
location)` for each redirect (follow them by hand, at most `MAX_REDIRECTS`). Where our own code looks a name up (the
converter), also connect only to one of `publicAddresses(found)`.

## Secrets

| Name | What for |
| --- | --- |
| `SITE_SECRET` | signs addresses and tokens (`core/sign.ts`); the first deploy makes it |
| `SETUP_CODE` | lets the first account in; only a Sang without `LIVE` needs it |

`LIVE` (a service binding) and `LIVE_SITE` (its address) aren't secrets, but aren't in the repository either: the deploy
looks them up and adds them. Nothing here logs a password, a word, an address or a query's values: use `forLog(error)` from `core/errors.ts`.
Cloudflare's own log has each request's address without what's after the `?` (`redact_query_string`), and the page never
sends its whole address along (`referrer-policy` in `core/headers.ts`): other apps share links into `/share?text=…`.
