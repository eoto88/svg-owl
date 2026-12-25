#!/usr/bin/env bash
# Prepares the automatic backup to S3 storage (backup.sh). To run twice:
#   1. creates ~/.config/svg-owl/backup: s3.env to fill in, and restic-password (generated);
#   2. once s3.env is filled in, installs and enables the daily timer.
# Running it again always keeps the existing settings and password.
set -euo pipefail
# shellcheck source=scripts/backup/common.sh
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
UNITS="$CONFIG_HOME/systemd/user"

umask 077
mkdir -p "$CONFIG"
chmod 700 "$CONFIG"
if [[ ! -s "$CONFIG/restic-password" ]]; then
  openssl rand -base64 33 | tr -d '\n' >"$CONFIG/restic-password"
  echo "restic password generated. Copy it NOW to your password manager (without it, backups are unreadable):"
  echo "  cat $CONFIG/restic-password"
fi
if [[ ! -f "$CONFIG/s3.env" ]]; then
  cat >"$CONFIG/s3.env" <<'CONF'
# S3-compatible storage. Replace ENDPOINT and BUCKET, and fill in the keys.
RESTIC_REPOSITORY=s3:https://ENDPOINT/BUCKET/svg-owl
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_DEFAULT_REGION=
CONF
fi
chmod 600 "$CONFIG/s3.env" "$CONFIG/restic-password"

complete() (
  # shellcheck disable=SC1091
  source "$CONFIG/s3.env"
  [[ -n "${RESTIC_REPOSITORY:-}" && "$RESTIC_REPOSITORY" != *ENDPOINT* && "$RESTIC_REPOSITORY" != *BUCKET* ]] &&
    [[ -n "${AWS_ACCESS_KEY_ID:-}" && -n "${AWS_SECRET_ACCESS_KEY:-}" ]]
)
if ! complete; then
  echo "Now fill in $CONFIG/s3.env (address, bucket and keys), then run this script again."
  echo "The timer is not enabled yet."
  exit 0
fi

mkdir -p "$UNITS"
cat >"$UNITS/svg-owl-backup.service" <<UNIT
[Unit]
Description=Backup of SVG Owl to S3 storage

[Service]
Type=oneshot
ExecStart="$PROJECT/scripts/backup/backup.sh"
Nice=10
IOSchedulingClass=idle
UNIT
cat >"$UNITS/svg-owl-backup.timer" <<'UNIT'
[Unit]
Description=Daily backup of SVG Owl

[Timer]
OnCalendar=*-*-* 12:30
# Computer off at that time: done at the next login.
Persistent=true
RandomizedDelaySec=10min

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now svg-owl-backup.timer
echo "Timer enabled. First backup: systemctl --user start svg-owl-backup"
echo "Log: journalctl --user -u svg-owl-backup"
