#!/bin/sh
# setup.sh: sets PocketGod up on this computer (macOS, Linux), step by step: docs/setup.md. Run it again any time.
cd "$(dirname "$0")" || exit 1
exec python3 launch/setup.py "$@"
