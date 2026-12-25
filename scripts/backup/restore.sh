#!/usr/bin/env bash
# Restores a backup in a NEW folder: never replaces the files in place.
#   scripts/backup/restore.sh                       lists the backups
#   scripts/backup/restore.sh <id|latest> <folder>  restores in <folder> (missing or empty)
# Then compare, and copy what is missing by hand.
set -euo pipefail
# shellcheck source=scripts/backup/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
[[ -f "$CONFIG/s3.env" && -s "$CONFIG/restic-password" ]] || {
  echo "No settings in $CONFIG. On a new computer: recreate them with your keys and password." >&2
  exit 1
}
load_repository

if [[ $# -eq 0 ]]; then
  restic snapshots --tag "$TAG"
  exit 0
fi
[[ $# -eq 2 ]] || { echo "Usage: scripts/backup/restore.sh <id|latest> <folder>" >&2; exit 1; }
if [[ -e "$2" && -n "$(ls -A "$2" 2>/dev/null || echo file)" ]]; then
  echo "Refused: $2 exists and is not an empty folder." >&2
  exit 1
fi
# The two folders of the backup: the drawings, and the copy of the database.
mapfile -t paths < <(restic snapshots --json --tag "$TAG" "$1" |
  python3 -I -c 'import json, sys; print(*json.load(sys.stdin)[-1]["paths"], sep="\n")')
[[ ${#paths[@]} -gt 0 ]] || { echo "Backup not found: $1" >&2; exit 1; }
mkdir -p "$2"
for p in "${paths[@]}"; do
  target=drawings
  [[ "$p" == */svg-owl/database ]] && target=database
  restic restore "$1:$p" --tag "$TAG" --target "$2/$target"
done
echo "Restored in $2: drawings/ and database/ (library.db, to copy to data/)."
