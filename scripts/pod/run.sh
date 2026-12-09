#!/bin/sh
# Runs the extension in a local container shaped like a locked-down Linux pod (read-only root filesystem, non-root user; see README, "Running in a Linux container"). Needs Docker; pulls the public
# image node:24-bookworm (a download only: nothing of this project is sent anywhere, the repo is mounted read-only). Nothing outside the container is touched.
#
#   scripts/pod/run.sh smoke      the smoke test (bash: the image has no zsh) with a read-only rootfs, uid 10001, small writable tmpfs for /tmp and HOME
#   scripts/pod/run.sh test       npm test in the same container
#   scripts/pod/run.sh strict     scripts/pod/scenario.mjs with EVERYTHING read-only except the data dir: the service must work and write only there
#   scripts/pod/run.sh writes     the same with /tmp and HOME writable, then lists what ended up there
# Variables: POD_TMP_OPTS (default rw,exec,size=256m; try rw,noexec,size=256m: the one smoke step that runs a script from /tmp then fails), POD_NO_INIT=1 (no init as PID 1)
set -eu
root=$(cd "$(dirname "$0")/../.." && pwd)
image=${POD_IMAGE:-node:24-bookworm}
tmpopts=${POD_TMP_OPTS:-rw,exec,size=256m}
init=--init; [ "${POD_NO_INIT:-}" = 1 ] && init=
name="termblocks-pod-$1-$$"
common="--rm --network none $init --read-only --user 10001:10001 --cap-drop ALL --security-opt no-new-privileges --name $name -v $root:/ext:ro -w /ext"
case "${1:-}" in
  smoke) exec docker run $common --tmpfs /tmp:$tmpopts --tmpfs /home/pod:rw,size=64m,uid=10001,gid=10001 -e HOME=/home/pod $image node scripts/smoke.mjs bash ;;
  test)  exec docker run $common --tmpfs /tmp:$tmpopts --tmpfs /home/pod:rw,size=64m,uid=10001,gid=10001 -e HOME=/home/pod $image npm test ;;
  strict) exec docker run $common --tmpfs /data:rw,exec,size=128m,uid=10001,gid=10001 -e HOME=/home/nowrite -e MODE=strict $image node scripts/pod/scenario.mjs ;;
  writes) exec docker run $common --tmpfs /data:rw,exec,size=128m,uid=10001,gid=10001 --tmpfs /tmp:$tmpopts --tmpfs /home/pod:rw,size=32m,uid=10001,gid=10001 -e HOME=/home/pod -e MODE=writes $image node scripts/pod/scenario.mjs ;;
  *) echo "usage: $0 smoke|test|strict|writes" >&2; exit 2 ;;
esac
