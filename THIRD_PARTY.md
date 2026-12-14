# Third-party code and assets

The Spark library (`src/`, `dist/spark.min.js`) has no dependencies.

The Spark Editor (`editor/`, `dist/editor/index.html`) includes:

| what | where | license |
| --- | --- | --- |
| [Lit](https://lit.dev) 3 | bundled into `dist/editor/index.html` | BSD-3-Clause |
| [Mediabunny](https://mediabunny.dev) 1.66 (MP4/WebM muxing over WebCodecs, for video export), unmodified; source at https://github.com/Vanilagy/mediabunny | bundled into `dist/editor/index.html` | Mozilla Public License 2.0 |
| Widgets from [Foyer Studio](https://github.com/hotspoons/foyer-studio): icons, number scrubber, context menu, toast, shared styles | `editor/src/foyer/` (see the README there for the exact files and changes) | Apache-2.0 (`editor/src/foyer/LICENSE-APACHE`) |
| [Heroicons](https://heroicons.com) path data (in Foyer Studio's icon set) | `editor/src/foyer/icons.js` | MIT |
| [Jost](https://fonts.google.com/specimen/Jost) font, 400 and 600 | `editor/fonts/`, inlined into the editor page | SIL Open Font License 1.1 (`editor/fonts/JOST-LICENSE.txt`) |

The editor's timeline, transport and theme follow Foyer Studio's timeline view, transport bar and design
tokens closely.
