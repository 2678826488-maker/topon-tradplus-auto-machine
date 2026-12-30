#!/usr/bin/env bash
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { printf '{"step":"UPDATER_INSTALL","status":"FAILED","error_code":"SUDO_REQUIRED"}\n'; exit 1; }
repo_dir=$(cd "$(dirname "$0")" && pwd)
install_dir=/usr/local/lib/feishu-create-assistant
install -d -m 0755 "$install_dir"
install -m 0755 "$repo_dir/fetch-and-update.sh" "$install_dir/fetch-and-update.sh"
install -m 0755 "$repo_dir/server-update.sh" "$install_dir/server-update.sh"
install -m 0644 "$repo_dir/feishu-create-assistant-update.service" /etc/systemd/system/feishu-create-assistant-update.service
install -m 0644 "$repo_dir/feishu-create-assistant-update.timer" /etc/systemd/system/feishu-create-assistant-update.timer
systemctl daemon-reload
systemctl enable --now feishu-create-assistant-update.timer
printf '{"step":"UPDATER_INSTALL","status":"SUCCESS","error_code":null}\n'
