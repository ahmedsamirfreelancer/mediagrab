# Build Resources

Icons and installer artwork used by electron-builder.

## The mark

An arrow dropping into an open, cupped tray, in paper white (`#f6f5f1`) on a
teal squircle (`#13978b` to `#0a6c64`). `icon.svg` is the large-size source.

Sizes 40px and under use their own drawing (a shorter arrow with air above the
cup) so the mark stays legible on the taskbar and in title bars. Every frame in
`icon.ico` (16, 20, 24, 32, 40, 48, 64, 128, 256) is rendered at its exact
size, not shrunk from the 512.

The same files feed:

- `server/public/icon.ico` / `icon.png` (window icons), `favicon.png` (32px)
- Android `mipmap-*` launchers, adaptive foregrounds (background `#0E8A7F`), splashes
- `installerSidebar.bmp` (164x314) and `installerHeader.bmp` (150x57)

The in-app mark (`.mark`, `#i-grab`) and the embed bar mark (`grab` in
`preload-icons.js`) draw the same glyph with the `--brand` token.

## Release notes

`release-notes.md` is picked up by electron-builder for the GitHub release and the
update metadata. Rewrite it for every version: plain Egyptian Arabic about what the
user gains, never commit messages.
