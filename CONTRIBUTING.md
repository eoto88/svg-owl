# Contributing

```bash
npm install
SVG_DIR=examples DATA_DIR=/tmp/svg-owl npm run dev   # http://localhost:4200, reloads on changes
npm test                                             # index, search, tags, security
test/backup.test.sh                                  # backup, on a temporary repository (needs restic)
npm run format                                       # checks the formatting
```

`npm run dev` serves the interface from port 4200 and the API from port 8090.

## Rules that must hold

- Never write to the folder of drawings.
- The server only listens on `127.0.0.1` and checks `Host` and `Origin`. The client sends identifiers, never paths.
- Never send a raw SVG to the interface: downloaded files may contain scripts. Only send PNG thumbnails.
- Indexing never overwrites a `manual` tag, a `rejected` tag, a correction or an origin.
- Do not add drawings to the repository unless you made them and accept the MIT license.

## Add a tag

Add an entry to `server/vocabulary.json`:

```json
{
  "id": "hedgehog",
  "parent": "animals",
  "label": { "en": "Hedgehog", "fr": "Hérisson" },
  "words": { "en": ["hedgehog"], "fr": ["herisson"] },
  "hints": ["sonic"]
}
```

- `id`: the English label in lowercase, with hyphens. It is stored in people's databases: do not change it later.
- `words`: translations and synonyms, without accents. Regular plurals are automatic; list the others ("wolf", "wolves").
- `hints`: words that imply the tag in a file name but mean something more precise in a search.
- `abstract`: `true` for what cannot be recognized in a picture ("Sports", "Retro"), so that it is not suggested.

`glossary` holds words that are translated in searches without being tags, such as black/noir. The tests check that every entry gives the same results in both languages.

## Add a license

Add an entry to `server/licenses.json`. `commercial` is what the license usually allows: `yes`, `conditions` or `no`. Check it in the official text, and use `conditions` when in doubt. The `id` is stored in people's databases: do not change it later.

## Add a language to the interface

Copy `src/app/i18n/en.ts`, translate it, and add it to `src/app/i18n/language.service.ts`. The build fails if a text is missing. The labels of the tags and the words of the search are in `server/vocabulary.json`; `server/words.mjs` currently expects English and French.
