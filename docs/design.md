# Design

A living room at night. The page is dark and quiet and the film is the lamp. The room, its circles and its effects are
hand-made and stay as they are; everything around them is calm so that they stand out.

See every screen on made-up data: `pnpm --filter @sang/web gallery`, then http://localhost:5180. Add `?theme=light` or
`?state=loading`, `empty`, `failed`, `offline`, and `?long` for names as long as people's own. It isn't part of the built app.

## Rules

1. **People first, then films.** Rooms with somebody in them come before everything else.
2. **Marigold means "press play".** The one main button of a screen, progress, what's chosen, the mark. Never decoration.
   Red means live. Rings around the circles keep their own colours (`--ring-*`).
3. **People are round, films are 16:9, a room is a picture with faces on it**, at its top right, where the circles are inside.
4. **One thing, one word.** Queue (the room's, for now), playlist (kept), download (on this device), keep a copy in Sang.
5. **One `⋮` per thing**, Details first. The row or card itself plays. Nothing has a second small button.
6. **Every page has five states**: loading (grey shapes, and after 8 s "it is slow"), empty, failed with Try again, offline, full.
   `PageState` draws the first four. A failed request never looks like an empty list.
7. **What a page shows is in its address**: tab, order, filter, search words.
8. **A page is as wide as the window, whatever is in it.** One name that pushes it wider makes a phone open it zoomed in,
   with the bar out of sight. Lists are `List`, a grid names its columns (`grid-cols-1` too), and what stands beside
   something in a row may shrink (`min-w-0`).
9. **No glow but the film's** (`shadow-lamp`), no gradients but the shade under words on a picture.

## Where things are

| Folder | What | It may not |
| --- | --- | --- |
| `apps/web/src/ui` | tokens, primitives, gestures, how Sang says times and sizes. Import from `@/ui` | fetch, keep app state, know a route |
| `apps/web/src/shell` | `Frame` (sidebar, the phone's bar, skip link) and `Shell`, which fills it and holds the sheets any page may open (`useSheets`) | |
| `apps/web/src/screens` | every page outside a room, in two files: `Rooms.tsx` is the view (data and callbacks in, look out), `RoomsPage.tsx` asks the server and fills it | the view: fetch, know the router |

A new page: draw the view in the gallery in all its states, then write the `…Page.tsx` beside it and add the route in
`app/router.tsx`. `loaded(query)` turns a query into what `PageState` takes; `sentence(error)` into what a person reads.

What Home doesn't show at first isn't in its first download: sheets, menus and messages arrive when the page is quiet
(`whenQuiet`). Keep it so: `later` for anything behind a tap that brings a library with it. Without a connection, or after
a newer Sang took the place of this one, it says so and opens the next time. React's `lazy` would take the page down, and
the film with it.

Until the app's code is there, `index.html` shows the mark, and after twelve seconds a sentence and Try again. A page's code
and who is signed in are fetched side by side (`app/firstPage.ts`); what a page needs at once is asked for in its route's
`loader`, not first when it is drawn.

## Tokens

`tokens.css` holds every colour, time and size; `theme.css` gives Tailwind their names (`bg-surface`, `text-muted`,
`text-heading`, `rounded-film`, `duration-(--quick)`). Type a colour, a size or a time nowhere else.
`data-theme="dark"` on an element makes that part dark on a light page: the player and everything over a film use it.
`test/contrast.test.ts` reads the file and checks each pair in use: 4.5 for words, 3 for edges.

Headings are Anek (Ek Type, open licence, only the bold weights, in `ui/fonts`), 27 kB. Gujarati, in headings and in small
text, is Google Sans (open licence, all weights, 39 kB that only a page with Gujarati in it fetches). Everything else is the
device's own font. Sizes: `display title heading body label small micro`. Nothing is smaller than `micro`, 12 px.

Widths: `tablet` 600, `side` 768 (the sidebar appears, as icons), `laptop` 1024, `wide` 1200 (with names), `huge` 1600.
`flat` is a phone on its side: big pictures get smaller there, so that the button under them stays in sight.
On its side a phone shows nothing but Sang: the app takes the clock, the battery and the buttons away, a browser does it as
the phone is turned (`app/turned.ts`). What is left at the edges is the camera. So a page's own edges are `--edge-l` and
`--edge-r`, never `--edge-x` alone, a row that is pushed sideways is `bleed` (it goes on to the edge of the glass, and begins
where the page does), and over the film `--cut-l` and `--cut-r` say how much the camera takes.
Mouse and finger differ by variant, not by width: `mouse:`, `touch:`. `calm:` is reduced motion.

`cx` only joins class names, so two that say the same thing (`h-10` and `h-12`) may not meet on one element: which of
them counts would be chance. `className` on a piece is for where it lies (margins, place, width); for how it looks it has
a prop (`look`, `size`, `grow`). `looks` checks every screen for such a pair.

## The pieces

| Piece | Use it for |
| --- | --- |
| `Button`, `ButtonLink`, `IconButton` | `look` main (one a screen), plain, quiet, danger, film (over a picture). `busy` keeps its size |
| `Sheet` | anything over a page: from the bottom on a phone, a window on a laptop. `onBack` for a step inside it, `actions` for its buttons: always the row at its foot. `by` for what changes the picture behind it: nothing is darkened, and a laptop shows it above that button. The phone's Back closes it |
| `MoreMenu`, `ActionMenu` | `⋮` and other lists of things to do. A sheet on a phone, a pop-up on a laptop. `false` entries are skipped |
| `Confirm` | only before what can't be undone. Otherwise do it and offer Undo with `say` |
| `say(text, { action, bad })` | one message at a time, only for what the page doesn't show already |
| `Field`, `PasswordField`, `SearchField` | a name above, a hint or an error below; errors are read out |
| `Rows` with `SwitchRow`, `LinkRow`, `StepperRow`, `CheckRow`, `ChoiceList` | settings and everything like them |
| `Segments`, `TabLinks`, `Pick` | two to four words side by side; parts of a page, by address; the device's own picker |
| `Face`, `Faces`, `Emblem` | people, who's there, a room. Drawn from the name; a letter until then |
| `Still`, `FilmCard`, `FilmRow`, `PlaylistCard`, `PlaylistCover` | films and playlists. With no picture, the title on its own colour |
| `RoomDoor`, `RoomChip`, `RoomRow` | a room with people in it, one without, one in a list |
| `JobLine` | anything being made or fetched: queued with its place, running, waiting to try again, partly here, failed, cancelled |
| `List`, `Filters` | rows of films or rooms, side by side on a laptop; what narrows a page down, in one line |
| `Page`, `PageTitle`, `Shelf`, `Grid`, `Heading`, `PageState`, `Empty`, `Bone` | the frame of a page. `Page` sets the browser's title and always says the h1 |
| `usePicking`, `PickBar`, `Tick` | picking many |
| `useHold`, `useRowDrag`, `useSideSwipe`, `pullDown`, `useBackLayer`, `installTouchHold` | gestures, as they have always felt. A finger that stays opens no menu and selects no text (`theme.css`), but for a message in the chat and what one writes |
| `clock span left bytes count people until ago` | the only way to say these |

`LinkProvider` gives `ui` the router's link; `ui` itself knows no router.

## The room

`screens/room/RoomFrame` is the room's window. It knows nothing of rooms or players; every part comes in through a slot, and
`/r/friday` in the gallery shows it with stand-ins (`?paused`, `?film=none`, `?alone`, `?notice=wait`, `?ended=full`;
`/library?mini=1` for the small one).

| Shape | When | What |
| --- | --- | --- |
| `upright` | a phone, a small window | film, one line for film and room, chat. Queue and people come over the chat |
| `side` | a phone on its side, fullscreen on anything wide | only the film; one window beside it when asked for |
| `tall` | fullscreen on an upright phone | only the film, in the middle; its controls in the black around it. The chat comes from below |
| `wide` | from 1000 × 560 | bar, film, its title, what comes next; chat, queue or people in a card beside it |
| small | `mini` | the film alone, in the corner it was pulled to, over any page |

- **All shapes are the same elements**, with other classes. Moving the film to another parent would start it anew.
- From the bottom up: `stage`, `floating` (reactions, effects; can't be touched), the bar and `controls`, `notice`, `over`
  (emoji bar, pop-ups), and `circles` over the whole window.
- The emoji bar stays when the chat opens, except held upright. Its button is always among the film's controls (`side`,
  `wide`), so a chat beside the film has none. Under the film the chat has one: for its own row (`upright`), and for the bar
  where the controls have no room (`tall`). Pressing an emoji brings neither the title nor the controls.
- **A held emoji grows** evenly over the finger, from a tap's size to half the film's height (170 px at most), and waits
  there. Let go, it flies that big over everyone's film, as a part of their own film's height. It lies under the circles.
- **Twelve emojis do something when tapped** (`features/reactions/special.ts`): the phone's light, volume, brightness, light
  for a face, downloads, the time in the chat, ten seconds back, a mark, no circles, a softer film. They look like any other,
  nothing says what they do, and they're off until someone turns them on. Held, they're sent. What only the app can do
  isn't in the bar or the list of a browser, and keeps its place in the account's.
- **Light for a face** is a warm white in the blank bars beside the picture and a thin ring round the whole screen, in any theme.
- **Your marks** (🔖) stand on the film's line, only for you: a tap goes there, a hold takes one away.
- The window beside an only film (`side`) takes a third, 300 px at most. When that leaves the controls too little room, the
  buttons for a TV and for captions go: the film's settings have both.
- **What is beside the film is switched from the film**: the queue and the chat by their buttons, the people by the room's
  name. So the window has no tabs: the queue and the people have a heading with a button to close them, the chat only that
  button, over its first lines. What is done with all of the queue, and a plus for more, stand in its heading. A finger closes each of them too: aside beside the film, down under it.
- **The queue is one list**: what was on, what is on, what comes next. Picking one changes only which one is on, never the order.
  Only the one that's on looks different, and its heading says where that is: 4 / 57. Any of them can be moved.
- **Playing something new takes the place of the queue.** So wherever something is picked while others wait, it's said beside
  the button, and adding it to the end is offered too. A playlist comes whole, also when it's begun in its middle.
- **At the film's top right lies nothing but one circle**: how much of the film is saved here, until all of it is. A tap pauses
  that. The call's circles start there too, over it, and a touch on one of them is theirs. Lock, settings and captions sit along the bottom.
- The frame decides when the controls go (2.2 s, never while `running` is false or `busy`) and what is open beside the film.
  The parts read it: `useStage()` gives `layout awake wake rest side setSide mini`, `--foot` the height the controls take now.
- On an upright phone the film's line lies on its lower edge, over the frame's: 16 px of it above, 8 below for a finger. While
  the controls are away a tap on it only brings them.
- **`room={null}`: someone watches alone** (`?solo` in the gallery). The bar has no people, the film's name is the page's, and
  the window beside the film is the queue.
- `notice` is for what the room waits for. `say` is for what happened. People coming and going are a line in the chat.
- The list of people says what may keep the film from going with each of them, the sign that explains a pause first, then the
  call. The same few words stand behind "Waiting for ravi". None of it goes on the call's circles.
- `RoomEnded` says why there is no room any more and offers the way on. `roomMenu` is the room's `⋮`: watch, room, yours.
- `filmMenu` is what can be done with the film itself: details, save to a playlist, download. On a laptop it is the `⋮` beside
  the film's title, elsewhere the first lines of the one `⋮` there is.
- **Settings open over the film**, from the `⋮` or from the end of the film's own settings: nobody leaves a film to change one.
- Only the controls go while the film plays. The words around it and the chat stay bright: people read and write there.

## Checks

`pnpm --filter @sang/web looks` opens every screen, on a phone and a laptop, dark and light, and fails when axe finds
something, a finger can't hit a control (44 px), the page scrolls sideways, there isn't exactly one h1, or the console has an
error. `fits.spec.ts` opens them again with long names, on a phone of 320 px, with larger text, on its side and on a tablet,
and names what sticks out, or what lies under the camera of a phone on its side. `moves.spec.ts` walks through sheets, menus,
Back, picking, reordering and search with the keyboard. `room.spec.ts` turns the phone, makes the room small and wide, and
checks that the film is still the same one.
