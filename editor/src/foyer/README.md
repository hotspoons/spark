# Files from Foyer Studio

These widgets come from [Foyer Studio](https://github.com/hotspoons/foyer-studio), `web/` at commit
`485a7e7922fc113ed8d2fd01119a8c734f0acc0d`. They are licensed under the Apache License 2.0 (see
`LICENSE-APACHE` in this folder).

| file | source | changes |
| --- | --- | --- |
| `icons.js` | `web/ui-core/icons.js` | none (Heroicons path data, MIT) |
| `number-scrub.js` | `web/ui-core/widgets/number-scrub.js` | the field fills its element (`flex: 1`); its minimum width and padding come from `--foyer-number-min-width` / `--foyer-number-padding` (defaults unchanged) so narrow inspector rows fit |
| `context-menu.js` | `web/ui-core/widgets/context-menu.js` | import path for `icons.js` |
| `toast.js` | `web/ui-core/widgets/toast.js` | none |
| `shared-styles.js` | `web/ui-core/shared-styles.js` | none |
| `theme.js` | `web/ui-core/theme.js` | storage key `spark-editor.theme`; defaults to `dark` (and `auto` resolves to dark); in-memory fallback when `localStorage` is blocked |

The editor's timeline, transport and theme are new code, but they follow Foyer Studio's timeline view,
transport bar and design tokens closely (layout constants, zoom and trim behavior, colors and type).
