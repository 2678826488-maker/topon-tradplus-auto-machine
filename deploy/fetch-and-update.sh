#!/usr/bin/env bash
set -euo pipefail
umask 077
emit(){ printf '{"step":"%s","status":"%s","error_code":%s}\n' "$1" "$2" "${3:-null}"; }
fail(){ emit "$1" FAILED "\"$2\""; exit 1; }
[ "$(id -u)" -eq 0 ] || fail RELEASE_FETCH SUDO_REQUIRED
updater=/usr/local/lib/feishu-create-assistant
work=/var/lib/feishu-create-assistant/update
mkdir -p "$work"
url=https://github.com/2678826488-maker/topon-tradplus-auto-machine/releases/latest/download
version_file="$work/latest.version"
current_file="$work/current.version"
curl --fail --location --silent --show-error --retry 5 --retry-all-errors --connect-timeout 15 --max-time 60 "$url/feishu-create-assistant-release.version" -o "$version_file" || fail RELEASE_FETCH VERSION_DOWNLOAD_FAILED
version=$(tr -d '[:space:]' < "$version_file")
[[ "$version" =~ ^[A-Za-z0-9._-]{8,80}$ ]] || fail RELEASE_FETCH VERSION_INVALID
if [ -f "$current_file" ] && [ "$(tr -d '[:space:]' < "$current_file")" = "$version" ]; then
  emit RELEASE_FETCH SUCCESS
  exit 0
fi
stamp=$(date -u +%Y%m%dT%H%M%SZ)
archive="$work/release-$stamp.tar.gz"
checksum="$work/release-$stamp.sha256"
curl --fail --location --silent --show-error --retry 5 --retry-all-errors --connect-timeout 15 --max-time 180 "$url/feishu-create-assistant-release.tar.gz" -o "$archive" || fail RELEASE_FETCH DOWNLOAD_FAILED
curl --fail --location --silent --show-error --retry 5 --retry-all-errors --connect-timeout 15 --max-time 60 "$url/feishu-create-assistant-release.tar.gz.sha256" -o "$checksum" || fail RELEASE_FETCH CHECKSUM_DOWNLOAD_FAILED
( cd "$work" && sha256sum -c "$(basename "$checksum")" >/dev/null 2>&1 ) || fail RELEASE_FETCH CHECKSUM_MISMATCH
"$updater/server-update.sh" "$archive" "$version"
printf '%s\n' "$version" > "$current_file"
rm -f -- "$archive" "$checksum"
emit RELEASE_FETCH SUCCESS
