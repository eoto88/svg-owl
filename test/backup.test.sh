#!/usr/bin/env bash
# Full test of the backup on a local, temporary restic repository. Never uses real storage.
set -euo pipefail
PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
export SVG_DIR="$T/My drawings" DATA_DIR="$T/data" XDG_CONFIG_HOME="$T/config" XDG_STATE_HOME="$T/state"
export RESTIC_CACHE_DIR="$T/cache"
C="$XDG_CONFIG_HOME/svg-owl/backup"
mkdir -p "$SVG_DIR/Noël [v2]" "$DATA_DIR" "$C"
for i in $(seq 30); do echo "<svg id=\"$i\"/>" >"$SVG_DIR/Noël [v2]/drawing $i (copy)*.svg"; done
echo dxf >"$SVG_DIR/a.dxf"
echo '{}' >"$DATA_DIR/vocabulary.local.json"
python3 -I -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute("create table t(x)"); c.execute("insert into t values(1)"); c.commit()' "$DATA_DIR/library.db"
echo "RESTIC_REPOSITORY=$T/repository" >"$C/s3.env"
echo secret >"$C/restic-password"
B="$PROJECT/scripts/backup/backup.sh"
R="$PROJECT/scripts/backup/restore.sh"
ok() { echo "✔ $1"; }
ko() { echo "✖ $1" >&2; exit 1; }
status() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2]))' "$XDG_STATE_HOME/svg-owl/backup.json" "$1"; }

"$B" >/dev/null || ko "first backup"
[[ "$(status ok)" == True && "$(status lastTrial)" != None ]] || ko "first backup: status"
ok "first backup, check and trial restoration"
echo new >"$SVG_DIR/new.svg"
echo "{\"svgDir\": \"$SVG_DIR\"}" >"$XDG_CONFIG_HOME/svg-owl/config.json"
env -u SVG_DIR "$B" >/dev/null || ko "second backup"
[[ "$("$R" | grep -c '^[0-9a-f]\{8\} ')" == 2 ]] || ko "two backups expected"
ok "second backup, folder read from config.json"
"$R" latest "$T/restored" >/dev/null
diff -r "$SVG_DIR" "$T/restored/drawings" || ko "different restoration"
[[ -s "$T/restored/database/library.db" && -s "$T/restored/database/vocabulary.local.json" ]] || ko "no database"
ok "identical restoration"
if "$R" latest "$SVG_DIR" 2>/dev/null; then ko "restored over the originals"; fi
ok "refuses to restore in a folder with files"
echo wrong >"$C/restic-password"
if "$B" >/dev/null 2>&1; then ko "wrong password accepted"; fi
[[ "$(status ok)" == False && "$(status lastSuccess)" != None ]] || ko "failure not recorded"
ok "wrong password: failure recorded, last success kept"
echo secret >"$C/restic-password"
mkdir "$T/empty"
if SVG_DIR="$T/empty" "$B" >/dev/null 2>&1; then ko "empty folder accepted"; fi
ok "empty folder refused"
rm "$C/s3.env"
output="$("$PROJECT/scripts/backup/install.sh")"
[[ "$output" == *"not enabled yet"* ]] || ko "timer"
[[ ! -e "$XDG_CONFIG_HOME/systemd" ]] || ko "timer installed without keys"
if "$B" >/dev/null 2>&1; then ko "incomplete s3.env accepted"; fi
ok "incomplete s3.env: refused, timer not enabled"
