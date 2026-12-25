# SVG Owl

Local application (one computer, one user) to search a folder of SVG drawings. Code, comments and documentation in English; interface in English (default) and French.

## Rules
- **Never write to the folder of drawings** (`SVG_DIR`): the application only reads it.
- The server listens on `127.0.0.1` and checks `Host` and `Origin`. The client sends identifiers, never paths. Do not serve a raw SVG to the interface (downloaded files, possible scripts): only PNG thumbnails.
- Indexing never overwrites a `manual` tag, a `rejected` tag, a correction or an origin. Hints found in files are shown, never saved by themselves.
- What the user enters about a drawing goes in `hasChoices` and `carryChoices` (`server/indexer.mjs`): it follows a changed file and survives its absence.
- An English query and its French translation give the same results, in the same order.
- Every interface text goes in `src/app/i18n/en.ts` and `fr.ts`.
- Do not read `~/.config/svg-owl/backup` (S3 keys, restic password).
- Do not commit drawings or thumbnails from a personal collection: only `examples/`.

## Commands
- `npm start`: builds and runs on http://localhost:8090; `npm run dev`: development (port 4200)
- `npm run index` (`-- --all` to redo thumbnails and analysis)
- `npm test`, `test/backup.test.sh`, `npm run format`

## Structure
- `server/server.mjs`: API and static files; runs `indexer.mjs` in a separate process
- `server/indexer.mjs` → `render.mjs` (rendering processes: resvg, Inkscape as a fallback) → `analyze.mjs` (features)
- `server/db.mjs`: SQLite. Key of a drawing = SHA-256 of its content; `files` = its locations
- `server/series.mjs`: drawings delivered as one file per layer
- `server/words.mjs`, `vocabulary.json`: tags from names, queries turned into bilingual concepts; `search.mjs`: filters and ranking
- `server/origins.mjs`, `licenses.json`: author, source, license and commercial use; a change applies to the whole series
- `server/collections.mjs`: drawings grouped by project; a series is added or removed as a whole
- `server/clip.mjs` ↔ `clip/clip_worker.py`: vectors of pictures and texts, JSON over stdin/stdout
- `src/app/library.service.ts`: signal store, the whole API goes through it
- `clip/.venv`, `data/`, `dist/` can be regenerated, except `data/library.db` (tags, notes, favorites, origins, collections) and `data/vocabulary.local.json`
