# TopOn / TradPlus Create Assistant

This repository contains the Linux create-assistant code, synthetic tests, and the versioned deployment scripts.

The repository never contains platform keys, Feishu secrets, credential stores, request state, runtime logs, or real workbook data. Those remain on the server under their existing protected paths.

## Release flow

1. A push to `main` runs the synthetic test suite and Node syntax checks.
2. Only a successful test job creates a versioned GitHub Release containing the deployment tarball and SHA-256 file.
3. The server updater downloads the latest release, verifies the checksum and required files, validates syntax, and installs a new release beside the current one.
4. The updater switches `/opt/feishu-create-assistant/current` atomically and reloads only `feishu-create-assistant.service`.
5. If health checks fail, it restores the previous symlink and reloads the same service again. Workbench and other services are untouched.

The updater is intentionally not installed or enabled by this repository commit. The current production service remains unchanged until the one-time server installation is explicitly performed.

## Local verification

```bash
node --test tests/*.test.mjs
```

The tests use synthetic fixtures only and do not call Feishu, TopOn, TradPlus, or create real resources.
The updater is deliberately installed separately from the running assistant. The one-time bootstrap copies `deploy/fetch-and-update.sh` and `deploy/server-update.sh` to `/usr/local/lib/feishu-create-assistant`, installs the systemd service and timer, and enables only the updater timer. The running assistant is not changed by the bootstrap itself.
