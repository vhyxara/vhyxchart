# Changelog

## core and react 0.3.0, CLI 0.2.0

New
- `look: neon` for flowcharts. In your own bundle it is opt-in: `registerLook(neon)` from `@vhyxchart/core/neon` or
  `@vhyxchart/react/neon`. The script-tag bundle, the CLI and the VS Code extension include it.
- `icon`, `badge`, `size` and `accent` on flowchart boxes. An older file that already had these words in `classDef`
  or `style` lines now draws them.
- `parseWithPositions`, and `@vhyxchart/core/look` for tools that edit diagrams.

Changed
- Plain diagrams, the player and exported SVG are black and white: "active" is no longer blue, and the dark
  background is `#0a0a0a`. Saved SVG files and picture snapshots will differ.
- Captions use box names and everyday words ("Auth failed").
- In a sequence story, earlier messages turn grey as it plays.
- Theme the active state with `--vc-active` and `--vc-active-soft`.
- Packages no longer ship source maps.

Fixed
- The player button is labelled "Play" again when a story ends.
