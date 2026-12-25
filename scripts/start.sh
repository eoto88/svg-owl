#!/usr/bin/env bash
# Starts the server (used by the systemd service, which does not know nvm).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
NODE="$(command -v node || find "$HOME/.nvm/versions/node" -path '*/bin/node' 2>/dev/null | sort -V | tail -n1)"
[[ -n "$NODE" ]] || { echo "Node.js was not found." >&2; exit 1; }
exec "$NODE" server/server.mjs
