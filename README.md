# <img src="public/app-icon.svg" alt="" width="40" align="top"> SVG Owl

[![CI](https://github.com/eoto88/svg-owl/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/eoto88/svg-owl/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/eoto88/svg-owl)](https://github.com/eoto88/svg-owl/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Node.js 24.15+ or 26+](https://img.shields.io/badge/node-24.15%2B%20%7C%2026%2B-5FA04E?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Platform: Linux](https://img.shields.io/badge/platform-Linux-FCC624?logo=linux&logoColor=black)](#install)

Search your own folder of SVG drawings by keyword, theme, description ("owl on a branch") and features (silhouette, line art, stacked layers, complexity…). Made for people who collect files for laser cutting, plotting or engraving.

- **Bilingual**: "cats" and "chats" give exactly the same results. The interface is in English or French.
- **Local**: it runs on your computer, works offline and sends nothing anywhere.
- **Read only**: it never changes, moves or deletes anything in your folder of drawings.

![A search for "chats" finds the drawings named "cat", with the details of one of them](docs/screenshot.png)

## Install

You need Linux and [Node.js](https://nodejs.org) 24.15 or later in the 24 series, or 26 and up. macOS and Windows have not been tested. [Inkscape](https://inkscape.org) is optional: it renders the few files that the built-in renderer cannot.

```bash
git clone https://github.com/eoto88/svg-owl.git
cd svg-owl
npm install
SVG_DIR=examples npm start     # try it with the examples: http://localhost:8090
```

To use your own drawings, write their folder in `~/.config/svg-owl/config.json`, then run `npm start`:

```json
{ "svgDir": "~/Pictures/SVG" }
```

`scripts/install-desktop.sh` asks for this folder and adds SVG Owl to the applications menu (systemd required).

### Search by description (optional)

```bash
scripts/install-clip.sh
```

This installs [OpenCLIP](https://github.com/mlfoundations/open_clip) in `clip/.venv` (about 2.7 GB, CPU only, no sudo). It adds search by description, similar drawings and suggested tags. Without it, everything else works. Once installed, it works offline.

## Use

- **Search**: drawings that match the words come first, then those found from the picture (magnifier icon). When nothing really matches, the latter are approximate.
- **New files**: found at startup, or with "Refresh".
- **Tags**: taken from the names of folders and files. A tag that you add or remove is never overwritten by indexing, and follows the file when it is renamed or moved.
- **Several drawings**: tick the cards (or Ctrl + click), or use "Select all", then change their tags or their origin.
- **Origin and license**: author, source, license, commercial use and the credit to give. Filter a folder, select all and fill everything in at once; a batch only fills what is empty, unless you choose to replace. What a file says about itself, and the license texts delivered next to it, are shown as hints: nothing is saved until you decide.
- **Collections**: group drawings by project, without touching the folders. A collection shows how many of its drawings are not allowed for commercial use, or unknown, and copies the credits to give.
- **Group layers**: a drawing delivered as one file per layer appears only once; its layers are in the details.
- **Silhouette, line art and one piece** are estimates. Correct them in the details if needed.

The usual commercial use of a known license is only a reminder: read the license itself, and remember that trademarks and characters have their own rules.

### Your own vocabulary

`server/vocabulary.json` holds the known tags and their words in both languages. To add words that only make sense for your collection, create `data/vocabulary.local.json`, then restart:

```json
{
  "ignored": ["free sample"],
  "tags": [{ "id": "dog", "hints": ["rex"] }]
}
```

Names that contain "rex" then get the tag "Dog", and "free sample" is ignored.

## Settings

| Variable   | Default                            |                                        |
| ---------- | ---------------------------------- | -------------------------------------- |
| `SVG_DIR`  | `svgDir` in the configuration file | Folder of drawings                     |
| `DATA_DIR` | `data/`                            | Index, tags and thumbnails             |
| `PORT`     | `8090`                             | Local port, open to this computer only |

Your tags, notes, favorites, origins and collections are in `data/library.db`: keep a copy of it. An [encrypted backup to S3 storage](docs/backup.md) is available and off by default.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a vulnerability, see [SECURITY.md](SECURITY.md).

MIT license. Third-party components: [THIRD_PARTY.md](THIRD_PARTY.md).
