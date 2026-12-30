#!/usr/bin/env bash
set -euo pipefail
umask 077
emit(){ printf '{"step":"%s","status":"%s","error_code":%s}\n' "$1" "$2" "${3:-null}"; }
fail(){ emit "$1" FAILED "\"$2\""; exit 1; }
[ "$(id -u)" -eq 0 ] || fail RELEASE_UPDATE SUDO_REQUIRED
artifact=${1:-}
release_id=${2:-$(date -u +%Y%m%dT%H%M%SZ)}
[ -n "$artifact" ] && [ -f "$artifact" ] || fail RELEASE_UPDATE ARTIFACT_MISSING
[[ "$release_id" =~ ^[A-Za-z0-9._-]{8,80}$ ]] || fail RELEASE_UPDATE RELEASE_ID_INVALID
command -v flock >/dev/null 2>&1 || fail RELEASE_UPDATE LOCK_UNAVAILABLE
exec 9>/run/lock/feishu-create-assistant-update.lock
flock -n 9 || fail RELEASE_UPDATE UPDATE_ALREADY_RUNNING
base=/opt/feishu-create-assistant
release="$base/releases/$release_id"
stage="$base/releases/.${release_id}.new"
old=''
if [ -L "$base/current" ]; then old=$(readlink -f "$base/current" || true); fi
rm -rf -- "$stage"
mkdir -p "$stage"
tar -tzf "$artifact" >/dev/null 2>&1 || fail RELEASE_UPDATE ARTIFACT_INVALID
if tar -tzf "$artifact" | grep -Eq '(^|/)(\.\.(/|$)|runtime/|errorlg\.txt$|test-output\.tmp$|.*\.(db|sqlite|sqlite3|key|pem|p12))'; then
  fail RELEASE_UPDATE ARTIFACT_FORBIDDEN_CONTENT
fi
tar -xzf "$artifact" --no-same-owner -C "$stage" || fail RELEASE_UPDATE EXTRACT_FAILED
[ -f "$stage/scripts/service-supervisor.mjs" ] || fail RELEASE_UPDATE RELEASE_LAYOUT_INVALID
[ -f "$stage/deploy/feishu-create-assistant.service" ] || fail RELEASE_UPDATE RELEASE_LAYOUT_INVALID
node_bin=/opt/feishu-create-assistant-runtime/node-v26.13.0/bin/node
[ -x "$node_bin" ] || fail RELEASE_UPDATE NODE_RUNTIME_MISSING
for f in "$stage"/src/*.mjs "$stage"/scripts/*.mjs; do "$node_bin" --check "$f" >/dev/null 2>&1 || fail RELEASE_UPDATE SYNTAX_CHECK_FAILED; done
chown -R root:root "$stage"
mv -- "$stage" "$release"
ln -sfn "$release" "$base/current.new"
mv -Tf "$base/current.new" "$base/current"
install -m 0644 "$release/deploy/feishu-create-assistant.service" /etc/systemd/system/feishu-create-assistant.service
systemctl daemon-reload
systemctl reload-or-restart feishu-create-assistant.service
sleep 2
health="$release/deploy/health.sh"
[ -x "$health" ] || chmod 0755 "$health"
if ! "$health" | grep -q '"step":"ASSISTANT_SERVICE","status":"SUCCESS"'; then
  [ -n "$old" ] && [ -d "$old" ] && ln -sfn "$old" "$base/current.new" && mv -Tf "$base/current.new" "$base/current" && systemctl daemon-reload && systemctl reload-or-restart feishu-create-assistant.service || true
  emit RELEASE_ROLLBACK SUCCESS
  fail RELEASE_UPDATE HEALTH_CHECK_FAILED
fi
emit RELEASE_UPDATE SUCCESS
