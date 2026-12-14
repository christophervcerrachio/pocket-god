#!/bin/sh
# play.sh: opens PocketGod on this computer (macOS, Linux). Leave it running while your phone uses it.
cd "$(dirname "$0")" || exit 1
exec python3 launch/serve.py "$@"
