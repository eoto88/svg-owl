#!/usr/bin/env bash
# Encrypted backup (restic) of the folder of drawings and of the database, to S3-compatible storage.
# Run every day by the timer that install.sh sets up, or by hand.
#
# The S3 key of this computer should be able to add backups, not to delete them (docs/backup.md).
# Thumbnails, CLIP and node_modules are not sent: they can be regenerated.
set -euo pipefail
# shellcheck source=scripts/backup/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

CHECK_DAYS=7  # restic check
TRIAL_DAYS=30 # trial restoration
DATA="${DATA_DIR:-$PROJECT/data}"
DATABASE="$DATA/library.db"
STATUS="$STATE/backup.json" # read by the application, which warns about failures

umask 077
mkdir -p "$STATE"

# One backup at a time (timer and manual start).
exec 9>"$STATE/backup.lock"
flock -n 9 || { echo "A backup is already running."; exit 0; }

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

# status <true|false> <message> [field=value…]
status() {
  python3 -I - "$STATUS" "$@" <<'PY'
import json, os, sys
path, ok, message, *fields = sys.argv[1:]
try:
    with open(path) as f:
        status = json.load(f)
except Exception:
    status = {}
status.update(ok=ok == 'true', message=message)
status.update(x.split('=', 1) for x in fields)
with open(path + '.tmp', 'w') as f:
    json.dump(status, f, ensure_ascii=False, indent=2)
os.replace(path + '.tmp', path)
PY
}

# days_since <field>: 9999 if never
days_since() {
  python3 -I - "$STATUS" "$1" <<'PY'
import datetime, json, sys
try:
    with open(sys.argv[1]) as f:
        date = datetime.datetime.fromisoformat(json.load(f)[sys.argv[2]].replace('Z', '+00:00'))
    print((datetime.datetime.now(datetime.timezone.utc) - date).days)
except Exception:
    print(9999)
PY
}

fail() {
  trap - ERR
  echo "Backup failed: $1" >&2
  status false "$1" "lastAttempt=$(now)"
  notify-send --urgency=critical --app-name="SVG Owl" "SVG Owl: backup failed" "$1" 2>/dev/null || true
  exit 1
}
TRIAL=""
clean() { rm -rf "$COPY" ${TRIAL:+"$TRIAL"}; }
trap clean EXIT
trap 'fail "unexpected error on line $LINENO (journalctl --user -u svg-owl-backup)"' ERR

# ---------- Checks ----------
command -v restic >/dev/null || fail "restic is not installed"
[[ -f "$CONFIG/s3.env" && -s "$CONFIG/restic-password" ]] ||
  fail "no settings in $CONFIG (scripts/backup/install.sh)"
load_repository
[[ -n "${RESTIC_REPOSITORY:-}" ]] || fail "RESTIC_REPOSITORY is missing in s3.env"
if [[ "$RESTIC_REPOSITORY" == s3:* ]]; then
  [[ "$RESTIC_REPOSITORY" != *ENDPOINT* && "$RESTIC_REPOSITORY" != *BUCKET* ]] &&
    [[ -n "${AWS_ACCESS_KEY_ID:-}" && -n "${AWS_SECRET_ACCESS_KEY:-}" ]] ||
    fail "s3.env is incomplete: address, bucket or keys"
fi
DRAWINGS="$(find_svg_dir)"
[[ -n "$DRAWINGS" && -d "$DRAWINGS" ]] || fail "folder of drawings not found: ${DRAWINGS:-not configured}"
DRAWINGS="$(cd "$DRAWINGS" && pwd)"
# Empty folder (disk not mounted, moved…): do not pass that off as a backup.
COUNT="$(find "$DRAWINGS" -type f -iname '*.svg' | wc -l)"
((COUNT > 0)) || fail "no SVG in $DRAWINGS"
[[ -f "$DATABASE" ]] || fail "no database: $DATABASE"

# ---------- Consistent copy of the database, even while the application is running ----------
rm -rf "$COPY"
mkdir -p "$COPY"
python3 -I - "$DATABASE" "$COPY/library.db" <<'PY' || fail "the database could not be copied"
import sqlite3, sys
source = sqlite3.connect(sys.argv[1], timeout=30)
source.execute('VACUUM INTO ?', (sys.argv[2],))
copy = sqlite3.connect(sys.argv[2])
assert copy.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
PY
if [[ -f "$DATA/vocabulary.local.json" ]]; then cp "$DATA/vocabulary.local.json" "$COPY/"; fi

# ---------- Sending ----------
code=0
restic cat config >/dev/null 2>"$STATE/restic.log" || code=$?
if ((code == 10)); then # 10: the repository does not exist yet (any other error: create nothing)
  echo "First backup: creating the repository."
  restic init >/dev/null 2>"$STATE/restic.log" || fail "the repository could not be created: $(tail -n1 "$STATE/restic.log")"
elif ((code)); then
  fail "the repository cannot be reached: $(tail -n1 "$STATE/restic.log")"
fi
restic backup --quiet --host svg-owl --tag "$TAG" "$DRAWINGS" "$COPY" || fail "sending failed"

# ---------- Verification ----------
fields=()
if (($(days_since lastCheck) >= CHECK_DAYS)); then
  restic check --quiet || fail "restic check found an error in the repository"
  fields+=("lastCheck=$(now)")
fi
if (($(days_since lastTrial) >= TRIAL_DAYS)); then
  # The database and 20 random SVG files are restored, then compared with the originals.
  TRIAL="$(mktemp -d)"
  patterns=()
  mapfile -d '' -t chosen < <(cd "$DRAWINGS" && find . -type f -iname '*.svg' -printf '%P\0' | shuf -z -n 20)
  for f in "${chosen[@]}"; do
    # Special characters in names ([, *, ?) are taken literally.
    patterns+=(--include "/$(printf '%s' "$f" | sed 's/[][*?\\]/\\&/g')")
  done
  restore=(restic restore --quiet --host svg-owl --tag "$TAG")
  "${restore[@]}" --target "$TRIAL/database" "latest:$COPY" ||
    fail "the trial restoration failed"
  "${restore[@]}" --target "$TRIAL/drawings" "${patterns[@]}" "latest:$DRAWINGS" ||
    fail "the trial restoration failed"
  cmp -s "$COPY/library.db" "$TRIAL/database/library.db" || fail "the restored database is different"
  for f in "${chosen[@]}"; do
    cmp -s "$DRAWINGS/$f" "$TRIAL/drawings/$f" || fail "restored file is different: $f"
  done
  fields+=("lastTrial=$(now)")
fi

end="$(now)"
status true "Backup done ($COUNT SVG)" "lastSuccess=$end" "lastAttempt=$end" ${fields[@]+"${fields[@]}"}
echo "Backup done: $COUNT SVG and the database."
