#!/usr/bin/env bash
# Starts SVG Owl if needed, then opens it in the browser.
set -euo pipefail
systemctl --user start svg-owl
for _ in $(seq 40); do
  curl -fs -o /dev/null http://localhost:8090/api/status && exec xdg-open http://localhost:8090
  sleep 0.25
done
notify-send "SVG Owl" "The server is not responding: journalctl --user -u svg-owl" || true
exit 1
