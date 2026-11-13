#!/bin/zsh
# Puts ONNX Runtime, the engine Split into Parts runs its models on, where the app bundles it:
# src-tauri/resources/onnxruntime/libonnxruntime.dylib (ignored by git; its licence files beside it are committed). It is
# Microsoft's official macOS arm64 release, checked by its SHA-256. `tauri build` runs this first; run it once per checkout
# to split under `tauri dev` or in `pnpm test:split`. It does nothing when the library is already there. Cargo builds
# need nothing, as the app loads the library at run time. `ORT_TGZ=<path>` uses a release file already downloaded.
# Usage: zsh scripts/splitter/fetch-onnxruntime.sh
set -euo pipefail
VERSION=1.31.1
SHA256=2e1344a1926ee50eb25b38153cb6992c3567515aef0e677a1a520a1798896d6f
NAME=onnxruntime-osx-arm64-$VERSION
URL=https://github.com/microsoft/onnxruntime/releases/download/v$VERSION/$NAME.tgz
cd "${0:A:h}/../.."
DEST=src-tauri/resources/onnxruntime
if [[ -s $DEST/libonnxruntime.dylib &&"$(cat $DEST/VERSION_NUMBER 2>/dev/null)" == $VERSION ]]; then
	echo "ONNX Runtime $VERSION is in $DEST"
	exit 0
fi
WORK=$(mktemp -d)
trap 'rm -rf $WORK' EXIT
if [[ -n ${ORT_TGZ:-} ]]; then
	cp $ORT_TGZ $WORK/$NAME.tgz
else
	curl -fL --retry 2 -o $WORK/$NAME.tgz $URL
fi
echo "$SHA256  $WORK/$NAME.tgz" | shasum -a 256 -c -
tar -xzf $WORK/$NAME.tgz -C $WORK
mkdir -p $DEST
cp $WORK/$NAME/lib/libonnxruntime.$VERSION.dylib $DEST/libonnxruntime.dylib
cp $WORK/$NAME/LICENSE $DEST/LICENSE
cp $WORK/$NAME/ThirdPartyNotices.txt $DEST/ThirdPartyNotices.txt
cp $WORK/$NAME/VERSION_NUMBER $DEST/VERSION_NUMBER
echo "ONNX Runtime $VERSION is in $DEST"
