#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 Scripts/prepare-assets.py
xcodegen generate
pod install
