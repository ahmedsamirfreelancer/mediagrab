# Before calling a UI change done

Run an isolated instance (`MG_PORT`, `MEDIAGRAB_USERDATA`), then look with your own eyes.

## Sizes and themes

- [ ] 1440, 1024 and 390 wide, light and dark. No horizontal scroll at 390 (`scrollWidth == innerWidth`).
- [ ] Embed bar at 1200 and 600 (under 620 the mark hides and the chip shortens).
- [ ] Android `www` at 390: no desk-only controls, no Ctrl+V hints, ads shows Facebook only.

## Click every path

- [ ] Paste one link: the label reads «نزّل», the row goes waiting → % → «اتنزّل» with a thumbnail and play/folder/delete.
- [ ] Paste several links: «نزّل N», a single summary toast at the end.
- [ ] Type a word with each site pill: the site window opens with the bar; YouTube words show results in the app.
- [ ] In a site window: a per-post pill, «نزّل الكل» (armed second press over 10), select mode, folder chip, stop, close.
- [ ] Cancel a running download, then retry it. The server must stay up.
- [ ] Delete a finished file: the in-app confirm shows the path, Esc cancels.
- [ ] Folder chip: new folder, numbered folder, pick a base, open.
- [ ] Ads screen: Facebook and TikTok sources, a chip, every filter, open.
- [ ] Settings: quality, folder, login rows, update check. Changes apply without a save button.

## Details

- [ ] Long titles truncate with an ellipsis and keep a tooltip; Arabic and Latin titles align right.
- [ ] Hover, focus ring, active and disabled states on every control.
- [ ] Empty, loading and error states have words, not blanks.
- [ ] Popovers near window edges stay on screen.
- [ ] Latin digits everywhere; no English left in the UI; no typos.
- [ ] Icons: the mark at 16/24/32/48 on light and dark taskbars.
