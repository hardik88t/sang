# Sang

Watch films together, in time, with the people you like: one player for everyone, faces in small circles around the film,
chat, and reactions that fly over it.

![A room in Sang: a film with three faces in circles over it, reactions flying, and the chat beside it](docs/room.webp)

- **One film, the same second for everyone.** Play, pause and jump count for the whole room. Whoever has a slow line is
  waited for, but never for long.
- **Films from Google Drive, YouTube, a link, or a zip behind a link.** MKV films and sound that a browser can't play by
  itself (AC-3, DTS) play too.
- **Faces and voices around the film.** The film gets quieter while someone speaks.
- **A Library** with playlists, what you were in the middle of, and who may see what.
- **On your device.** A film saves itself while it plays, so it plays again without internet.
- **On a phone, a laptop, a TV.** As a web app, and as an Android app that also plays what browsers can't.

Everybody needs an account, and accounts are by invite.

This is the rebuild of Sang. The version people use today is on the `main` branch.

## Try it on your computer

Node 22.12 or newer, and pnpm.

```
pnpm install
pnpm dev
```

Then open http://localhost:5173 and sign in with any name. With a second name in another browser you have a room for two.

## Read on

- [Architecture](docs/architecture.md): where things are, and why
- [Working on it](AGENTS.md): the commands and the rules
- [Putting it live](docs/deploy.md), on your own Cloudflare account
- [Kept films](docs/kept-films.md), [sign-in and limits](docs/sign-in.md), [design](docs/design.md),
  [the Android app](docs/android.md), [browser tests](e2e/README.md)

MIT licensed.
