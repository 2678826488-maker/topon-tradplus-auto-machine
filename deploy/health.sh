#!/usr/bin/env bash
set -u
emit(){ printf '{"step":"%s","status":"%s","error_code":%s}\n' "$1" "$2" "${3:-null}"; }
systemctl is-active --quiet feishu-create-assistant.service && emit ASSISTANT_SERVICE SUCCESS || emit ASSISTANT_SERVICE FAILED '"SERVICE_INACTIVE"'
systemctl is-enabled --quiet feishu-create-assistant.service && emit ASSISTANT_AUTOSTART SUCCESS || emit ASSISTANT_AUTOSTART FAILED '"AUTOSTART_NOT_ENABLED"'
systemctl is-active --quiet feishu-workbench.service && emit WORKBENCH_SERVICE SUCCESS || emit WORKBENCH_SERVICE FAILED '"SERVICE_INACTIVE"'
ss -Hln 'sport = :8787' | grep -q . && emit ASSISTANT_PORT SUCCESS || emit ASSISTANT_PORT FAILED '"NOT_LISTENING"'
ss -Hln 'sport = :18770' | grep -q . && emit WORKBENCH_PORT SUCCESS || emit WORKBENCH_PORT FAILED '"NOT_LISTENING"'
