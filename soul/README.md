# MediaGrab: the look

One box, one list. Everything else gets out of the way.

## Identity

- **Paper and ink.** A warm paper ground (`--bg #f6f5f1`), white surfaces, near-black ink (`--ink #17161a`).
  Dark mode is a cool charcoal (`#111215`), not inverted paper.
- **One teal, for one thing.** `--acc #0a7d74` (dark: `#35c3b4`) is spent only on the action of the screen:
  the go button, the embed main action, a download pill, a progress hairline, the "done" badge. Nothing decorative is teal.
- **The mark.** An arrow dropping into an open, cupped tray, in paper white on a teal squircle (`--brand`).
  The same glyph appears as the app icon, the header mark, the embed bar mark, the favicon, the installer and Android.
  Sizes up to 40px use their own drawing; see `build/README.md`.
- **Type.** IBM Plex Sans Arabic, Latin digits, RTL done properly (`dir=auto` on anything user-typed: titles, paths, links).
- **Voice.** Short Egyptian Arabic verbs: «نزّل», «افتح», «دوّر», «اتنزّل», «ماتنزّلش», «جرّب تاني». No exclamation marks, no English in the UI.

## Tokens

`server/public/tokens.css` is the only place a colour, radius, shadow or timing is written.
The embed bar (`embed/bar.js`) carries a mirrored copy, because it is injected into third-party pages.
Change one, change both.

| Group | Tokens |
|---|---|
| Ground | `--bg --surface --surface-2 --hover --line --line-2` |
| Ink | `--ink --ink-2 --mute --faint` |
| Action | `--acc --acc-h --on-acc --acc-soft --acc-ink --ring` |
| Brand | `--brand --on-brand` (same in both themes) |
| State | `--bad --bad-soft --warn --warn-soft` |
| Shape | `--r-*` (8/10/14/20), `--h` 40, `--h-l` 56, `--sh-1..3` |

## Components

| Where | What |
|---|---|
| `ui.js` | `MGUI.el`, `icon`, `iconBtn`, `toast` (3 max, hover pauses, one action), `ask` (in-app confirm, Enter/Esc), `seg`, `enhanceSelect` |
| `style.css` | `.top` header with `.seg` views, `.box` big input + `.btn-go`, `.site` pills, `.folder-chip` + `.pop`, `.row` download rows with `.bar` hairline, `.empty`, `.fld` fields, `.mgs` select, modals (bottom sheet under 720px) |
| `embed/bar.js` | The one toolbar every site window gets: folder chip, one main action (arms on big batches), select toggle, counter, stop, menu, back, close, a note line, a progress hairline |
| `preload-icons.js` | Line icons for the embed windows; `#i-*` sprite in `index.html` for the app |

## Rules of thumb

- A label is said once. If the button says it, the heading doesn't.
- Explanations live in tooltips or inline under the thing, never in floating «؟» circles.
- No native `alert` / `confirm`: use `ask` in the app, an armed second press in embeds.
- Every state has a word: waiting, %, done, failed, cancelled. Every failure gets a reason and a retry.
- The view lives in the URL (`#ads`), so a refresh keeps you where you were.
