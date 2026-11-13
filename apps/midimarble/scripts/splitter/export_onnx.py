"""Makes the splitter model the app downloads on first use: Meta's Demucs `htdemucs_6s` (vocals, drums, bass, guitar,
piano, other) exported to ONNX with the STFT, mask and inverse STFT left out of the graph, as the app's host does them
(`src-tauri/src/modules/parts/demucs.rs`). The graph takes one 7.8 s segment as (mix, magnitude spectrogram) and returns
(x, the frequency branch's complex spectrogram per part, and xt, the time branch's audio per part).

Writes `htdemucs_6s.fp32.onnx` and `htdemucs_6s.onnx`, whose weights are stored as float16 and cast to float32 when ONNX
Runtime loads it, so it runs at full precision from half the download. Prints a JSON report: sizes, SHA-256 and how far
each graph's outputs are from PyTorch's on a real segment.

For the owner, once per model change; people never run Python. Needs `demucs` 4.1, `torch`, `onnx` and `onnxruntime`.
Usage: python -I export_onnx.py <out dir> <test.wav, 44.1 kHz stereo>
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import soundfile as sf
import torch
import torch.nn.functional as F
from demucs.pretrained import get_model
from einops import rearrange
from onnx import helper, numpy_helper

MODEL = "htdemucs_6s"
# Weights smaller than this stay float32: biases and norms are tiny and cast nodes cost more than they save
FP16_MIN_ELEMENTS = 1024


class Core(torch.nn.Module):
    """HTDemucs.forward from demucs 4.1.0 between `_magnitude` and `_mask`, unchanged otherwise."""

    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, mix, mag):
        m = self.m
        x = mag
        B, C, Fq, T = x.shape
        mean = x.mean(dim=(1, 2, 3), keepdim=True)
        std = x.std(dim=(1, 2, 3), keepdim=True)
        x = (x - mean) / (1e-5 + std)
        xt = mix
        meant = xt.mean(dim=(1, 2), keepdim=True)
        stdt = xt.std(dim=(1, 2), keepdim=True)
        xt = (xt - meant) / (1e-5 + stdt)
        saved, saved_t, lengths, lengths_t = [], [], [], []
        for idx, encode in enumerate(m.encoder):
            lengths.append(x.shape[-1])
            inject = None
            if idx < len(m.tencoder):
                lengths_t.append(xt.shape[-1])
                tenc = m.tencoder[idx]
                xt = tenc(xt)
                if not tenc.empty:
                    saved_t.append(xt)
                else:
                    inject = xt
            x = encode(x, inject)
            if idx == 0 and m.freq_emb is not None:
                frs = torch.arange(x.shape[-2], device=x.device)
                emb = m.freq_emb(frs).t()[None, :, :, None].expand_as(x)
                x = x + m.freq_emb_scale * emb
            saved.append(x)
        if m.bottom_channels:
            b, c, f, t = x.shape
            x = rearrange(x, "b c f t-> b c (f t)")
            x = m.channel_upsampler(x)
            x = rearrange(x, "b c (f t)-> b c f t", f=f)
            xt = m.channel_upsampler_t(xt)
        x, xt = m.crosstransformer(x, xt)
        if m.bottom_channels:
            x = rearrange(x, "b c f t-> b c (f t)")
            x = m.channel_downsampler(x)
            x = rearrange(x, "b c (f t)-> b c f t", f=f)
            xt = m.channel_downsampler_t(xt)
        for idx, decode in enumerate(m.decoder):
            skip = saved.pop(-1)
            x, pre = decode(x, skip, lengths.pop(-1))
            offset = m.depth - len(m.tdecoder)
            if idx >= offset:
                tdec = m.tdecoder[idx - offset]
                length_t = lengths_t.pop(-1)
                if tdec.empty:
                    pre = pre[:, :, 0]
                    xt, _ = tdec(pre, None, length_t)
                else:
                    xt, _ = tdec(xt, saved_t.pop(-1), length_t)
        S = len(m.sources)
        x = x.view(B, S, -1, Fq, T)
        x = x * std[:, None] + mean[:, None]
        xt = xt.view(B, S, -1, mix.shape[-1])
        xt = xt * stdt[:, None] + meant[:, None]
        return x, xt


def fp16_storage(src: Path, out: Path) -> int:
    """Stores large float32 weights as float16, each behind a Cast back to float32 that ONNX Runtime folds at load"""
    model = onnx.load(str(src))
    graph = model.graph
    casts, kept, converted = [], [], 0
    for init in graph.initializer:
        if init.data_type != onnx.TensorProto.FLOAT or int(np.prod(init.dims)) < FP16_MIN_ELEMENTS:
            kept.append(init)
            continue
        half = numpy_helper.from_array(numpy_helper.to_array(init).astype(np.float16), init.name + "__fp16")
        kept.append(half)
        casts.append(helper.make_node("Cast", [half.name], [init.name], to=onnx.TensorProto.FLOAT, name=init.name + "__cast"))
        converted += 1
    del graph.initializer[:]
    graph.initializer.extend(kept)
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.checker.check_model(model)
    onnx.save(model, str(out))
    return converted


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def snr_db(ref: np.ndarray, est: np.ndarray) -> float:
    return float(10 * np.log10(np.sum(ref.astype(np.float64) ** 2) / (np.sum((ref.astype(np.float64) - est) ** 2) + 1e-20)))


def main():
    out_dir, wav = Path(sys.argv[1]), sys.argv[2]
    out_dir.mkdir(parents=True, exist_ok=True)
    # The fused attention kernel has no ONNX export; the plain path is the same maths
    torch.backends.mha.set_fastpath_enabled(False)
    model = get_model(MODEL).models[0].eval()
    seg = int(model.segment * model.samplerate)
    audio, sr = sf.read(wav, dtype="float32", always_2d=True)
    assert sr == model.samplerate, f"expected {model.samplerate} Hz, got {sr}"
    start = min(sr * 2, max(0, audio.shape[0] - seg))
    mix = torch.from_numpy(audio[start:start + seg].T.copy())[None]
    mix = F.pad(mix, (0, seg - mix.shape[-1]))
    fp32 = out_dir / f"{MODEL}.fp32.onnx"
    half = out_dir / f"{MODEL}.onnx"
    report = {"model": MODEL, "sources": list(model.sources), "samplerate": model.samplerate, "segment_samples": seg}
    with torch.no_grad():
        mag = model._magnitude(model._spec(mix))
        core = Core(model).eval()
        ref_x, ref_xt = core(mix, mag)
        # Core plus the host's mask and inverse STFT is the whole model
        full = model(mix)
        mine = ref_xt + model._ispec(model._mask(model._spec(mix), ref_x), seg)
        report["core_vs_full_max_abs"] = float((full - mine).abs().max())
        report["mag_shape"] = list(mag.shape)
        torch.onnx.export(core, (mix, mag), str(fp32), input_names=["mix", "mag"], output_names=["x", "xt"], opset_version=17, dynamo=False)
    report["fp16_weights"] = fp16_storage(fp32, half)
    feeds = {"mix": mix.numpy(), "mag": mag.numpy()}
    for name, path in [("fp32", fp32), ("fp16", half)]:
        sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        x, xt = sess.run(None, feeds)
        report[name] = {
            "file": path.name,
            "bytes": path.stat().st_size,
            "sha256": sha256(path),
            "max_abs_x": float(np.abs(x - ref_x.numpy()).max()),
            "max_abs_xt": float(np.abs(xt - ref_xt.numpy()).max()),
            "snr_x_db": round(snr_db(ref_x.numpy(), x), 1),
            "snr_xt_db": round(snr_db(ref_xt.numpy(), xt), 1),
        }
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
