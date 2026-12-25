# shellcheck shell=bash disable=SC2034
# Settings shared by the backup scripts, which use the variables below.
PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
# Outside the project, readable by you only:
#   s3.env           RESTIC_REPOSITORY, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_DEFAULT_REGION
#   restic-password  password of the repository: without it, nothing can be read
CONFIG="${SVG_OWL_BACKUP_CONFIG:-$CONFIG_HOME/svg-owl/backup}"
STATE="${XDG_STATE_HOME:-$HOME/.local/state}/svg-owl"
COPY="$STATE/database" # fixed path: restic compares each copy with the previous one
TAG=svg-owl

load_repository() {
  set -a
  # shellcheck disable=SC1091
  source "$CONFIG/s3.env"
  set +a
  export RESTIC_PASSWORD_FILE="$CONFIG/restic-password"
}

# Same rule as server/config.mjs: SVG_DIR, then config.json.
find_svg_dir() {
  if [[ -n "${SVG_DIR:-}" ]]; then
    echo "$SVG_DIR"
  elif [[ -f "$CONFIG_HOME/svg-owl/config.json" ]]; then
    python3 -I -c 'import json, os, sys; print(os.path.expanduser(json.load(open(sys.argv[1])).get("svgDir") or ""))' \
      "$CONFIG_HOME/svg-owl/config.json"
  fi
}
