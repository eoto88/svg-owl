#!/usr/bin/env bash
# Installs CLIP (search by description), without sudo and without changing anything outside the project.
# Everything goes in clip/.venv: uv, Python 3.12, PyTorch (CPU), OpenCLIP and the model.
#   scripts/install-clip.sh [--yes]
# To uninstall: delete clip/.venv.
set -euo pipefail
PROJECT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="$PROJECT/clip/.venv"
UV_VERSION=0.9.18

if [[ "${1:-}" != --yes ]]; then
  echo "This downloads uv (astral.sh), Python and PyTorch packages, and a CLIP model (Hugging Face)."
  echo "About 2.7 GB on disk, in $BASE."
  read -rp "Continue? [y/N] " answer
  [[ "$answer" == [yY]* ]] || exit 1
fi

mkdir -p "$BASE"
export UV_CACHE_DIR="$BASE/cache" UV_PYTHON_INSTALL_DIR="$BASE/python" HF_HOME="$BASE/model"
export UV_LINK_MODE=hardlink HF_HUB_DISABLE_TELEMETRY=1
if [[ ! -x "$BASE/tools/uv" ]]; then
  # "Unmanaged" installation: touches neither PATH nor .bashrc / .profile.
  curl -fsSL "https://astral.sh/uv/$UV_VERSION/install.sh" | UV_UNMANAGED_INSTALL="$BASE/tools" sh
fi
UV="$BASE/tools/uv"
[[ -x "$BASE/env/bin/python" ]] || "$UV" venv --python 3.12 --managed-python "$BASE/env"
"$UV" pip sync --python "$BASE/env/bin/python" --torch-backend cpu "$PROJECT/clip/requirements.lock"
rm -rf "$BASE/cache"
echo "Downloading and trying the model…"
echo '{"id":1,"type":"texts","texts":["an owl"]}' | "$BASE/env/bin/python" "$PROJECT/clip/clip_worker.py" | cut -c1-120
echo "CLIP is installed. Restart SVG Owl to analyze your drawings."
