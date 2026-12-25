#!/usr/bin/env bash
# Adds SVG Owl to the applications menu. The server starts at the first click, not at login.
#   scripts/install-desktop.sh [folder of drawings]
# To uninstall: delete the files shown at the end.
set -euo pipefail
PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
CONFIG="$CONFIG_HOME/svg-owl/config.json"
UNIT="$CONFIG_HOME/systemd/user/svg-owl.service"
SHORTCUT="${XDG_DATA_HOME:-$HOME/.local/share}/applications/svg-owl.desktop"
[[ -f "$PROJECT/dist/svg-owl/browser/index.html" ]] || { echo "First run: npm run build" >&2; exit 1; }

FOLDER="${1:-}"
if [[ -z "$FOLDER" && ! -f "$CONFIG" ]]; then
  read -rep "Folder of your SVG drawings: " FOLDER
  FOLDER="${FOLDER/#\~/$HOME}"
fi
if [[ -n "$FOLDER" ]]; then
  [[ -d "$FOLDER" ]] || { echo "This folder does not exist: $FOLDER" >&2; exit 1; }
  mkdir -p "$(dirname "$CONFIG")"
  python3 -I - "$CONFIG" "$(cd "$FOLDER" && pwd)" <<'PY'
import json, sys
with open(sys.argv[1], 'w') as f:
    json.dump({'svgDir': sys.argv[2]}, f, ensure_ascii=False, indent=2)
PY
fi

mkdir -p "$(dirname "$UNIT")" "$(dirname "$SHORTCUT")"
cat >"$UNIT" <<UNIT
[Unit]
Description=SVG Owl

[Service]
ExecStart="$PROJECT/scripts/start.sh"
# Stopping the server must not close Inkscape, started from the application.
KillMode=process
Restart=on-failure
UNIT
cat >"$SHORTCUT" <<ENTRY
[Desktop Entry]
Type=Application
Name=SVG Owl
Comment=Search your SVG drawings
Comment[fr]=Chercher dans les dessins SVG
Exec="$PROJECT/scripts/open.sh"
Icon=$PROJECT/public/app-icon.svg
Categories=Graphics;
ENTRY
systemctl --user daemon-reload
echo "Installed:"
printf '  %s\n' "$CONFIG" "$UNIT" "$SHORTCUT"
