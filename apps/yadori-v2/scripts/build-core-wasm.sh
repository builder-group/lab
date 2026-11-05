#!/bin/sh
# Builds crates/core-wasm into src/environment/core/wasm. The wasm-bindgen CLI must match the crate version exactly, so
# when the installed one doesn't, a matching one is installed once under the target directory. Nothing global changes.
set -eu

cd "$(dirname "$0")/.."

out=src/environment/core/wasm
target_dir=${CARGO_TARGET_DIR:-$PWD/target}
wanted=$(awk '/^name = "wasm-bindgen"$/ { getline; gsub(/version = |"/, ""); print }' Cargo.lock)
if [ -z "$wanted" ]; then
	echo "build-core-wasm: no wasm-bindgen version in Cargo.lock" >&2
	exit 1
fi

tool=wasm-bindgen
if [ "$(wasm-bindgen --version 2>/dev/null | awk '{ print $2 }')" != "$wanted" ]; then
	tool="$target_dir/tools/$wanted/bin/wasm-bindgen"
	if [ ! -x "$tool" ]; then
		echo "build-core-wasm: installing wasm-bindgen-cli $wanted under target/tools" >&2
		cargo install wasm-bindgen-cli --version "$wanted" --locked --root "$target_dir/tools/$wanted" --quiet
	fi
fi

cargo build -p yadori-core-wasm --target wasm32-unknown-unknown --profile wasm --quiet
"$tool" "$target_dir/wasm32-unknown-unknown/wasm/yadori_core_wasm.wasm" --target web --out-dir "$out" --out-name core
