#!/bin/sh
# One-off, not part of the app: moves Kioku's local records of each workspace given from `<git dir>/kioku/`
# into `<git dir>/kioku/root/`, where Kioku reads them now (see `Workspace::local_dir` in
# `src-tauri/src/environment/workspace.rs`). The index, trust record and attribution keep their content, so
# agents' changes waiting in Changes stay credited and outside changes stay told apart. Run it with the app
# closed, before opening the workspace in a build that reads the new place:
#
#   sh apps/kioku/scripts/move-local-state.sh ~/Notes .local/kioku/lifeos
#
# A workspace in a subfolder of another repository, or in a linked worktree, had no working records before,
# so there is nothing to move for it. Delete this script once every workspace has moved.
set -eu

if [ "$#" -eq 0 ]; then
	echo "Usage: $0 <workspace folder>..." >&2
	exit 2
fi

for workspace in "$@"; do
	git_dir=$(git -C "$workspace" rev-parse --absolute-git-dir)
	prefix=$(git -C "$workspace" rev-parse --show-prefix)
	if [ -n "$prefix" ]; then
		echo "$workspace: inside another checkout, nothing to move"
		continue
	fi
	old="$git_dir/kioku"
	new="$old/root"
	if [ ! -d "$old" ]; then
		echo "$workspace: no records yet"
		continue
	fi
	if [ -e "$new/trusted.json" ] || [ -e "$new/attribution.json" ] || [ -e "$new/index.sqlite" ]; then
		echo "$workspace: $new already has records, left as they are" >&2
		continue
	fi
	mkdir -p "$new"
	moved=0
	for entry in "$old"/* "$old"/.[!.]*; do
		[ -e "$entry" ] || continue
		name=$(basename "$entry")
		[ "$name" = root ] && continue
		mv "$entry" "$new/$name"
		moved=$((moved + 1))
	done
	echo "$workspace: moved $moved entries to $new"
done
