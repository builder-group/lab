"""Fetch pinned SAM exports and verify them before they enter an app bundle."""
from pathlib import Path
import hashlib
import urllib.request

ROOT = Path(__file__).resolve().parent.parent
REVISION = '83ff27a7922d8473ea93ca5baee5bd63dcde919c'
MODELS = {
    'sam2_hiera_tiny_encoder.onnx': 'bf8c3c0eb5943b3376261aed4c52cf335161daad0dce5af9c1a243704550ca72',
    'sam2_hiera_tiny_decoder.onnx': '2008192a9ff55a2a9c46813a56015315f4230495f04e7a315dbedbe35f39a339',
}
for name, expected in MODELS.items():
    destination = ROOT / 'Resources' / 'Models' / name
    if destination.exists():
        data = destination.read_bytes()
    else:
        url = f'https://huggingface.co/shubham0204/sam2-onnx-models/resolve/{REVISION}/{name}'
        with urllib.request.urlopen(url) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != expected:
        raise RuntimeError(f'Checksum mismatch: {name}')
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix('.download')
    temporary.write_bytes(data)
    temporary.replace(destination)
    print(f'Verified {name}')
