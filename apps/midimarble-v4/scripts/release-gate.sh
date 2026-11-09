#!/bin/zsh
# The release gate: every check, one at a time, each under a hard limit, then the build table compared with the last good
# one (`scripts/build-table-baseline.json`). One line per check in <out>/summary.txt: name, exit code, seconds; logs beside it.
# A machine with 18 GB runs this comfortably; it waits while the load is above 25. Takes about 25 minutes.
# Usage: zsh scripts/release-gate.sh <out dir> [--no-blender] [--no-table]
export TMPDIR=${TMPDIR:-/tmp/claude-501/mm-agent}
mkdir -p $TMPDIR
OUT=${1:?out dir}
shift
mkdir -p $OUT
cd "${0:A:h}/.."
: > $OUT/summary.txt
failed=0

run() {
	local name=$1; shift
	local waited=0
	while (( $(sysctl -n vm.loadavg | awk '{print int($2)}') > 25 )); do
		(( waited++ > 20 )) && break
		sleep 30
	done
	local start=$SECONDS
	timeout 1500 "$@" > $OUT/$name.log 2>&1
	local code=$?
	(( code != 0 )) && failed=1
	echo "$name exit $code $(( SECONDS - start ))s" >> $OUT/summary.txt
}

run typecheck pnpm --filter @lab/midimarble-v4 typecheck
run lint pnpm --filter @lab/midimarble-v4 lint
run words node scripts/words-check.mjs
run unit npx vitest run --maxWorkers=2
# Before the e2e files: follow-camera.e2e compares with the Blender dumps this writes to .local/camera/
run camera pnpm --filter @lab/midimarble-v4 camera:check
for f in $(find src -name "*.e2e.test.ts" | sort); do
	run "e2e-$(basename $f .e2e.test.ts)" npx vitest run --config vitest.e2e.config.ts --maxWorkers=2 $f
done
run rust pnpm --filter @lab/midimarble-v4 test:rust
run split pnpm --filter @lab/midimarble-v4 test:split
run bindings pnpm --filter @lab/midimarble-v4 bindings:check
[[ " $* " != *" --no-blender "* ]] && run blender pnpm --filter @lab/midimarble-v4 blender:check
if [[ " $* " != *" --no-table "* ]]; then
	run table npx tsx scripts/build-table.ts $OUT/table.json
	run table-compare npx tsx scripts/compare-build-table.ts scripts/build-table-baseline.json $OUT/table.json
fi
echo "done, $( (( failed )) && echo FAILED || echo passed)" >> $OUT/summary.txt
exit $failed
