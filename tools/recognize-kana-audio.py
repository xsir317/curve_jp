"""Transcribe local MP3s with the fixed kaiwa-kana-ctc checkpoint, without reference text."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import time

import miniaudio
import numpy as np
import onnxruntime as ort

MODEL = "shrippen/kaiwa-kana-ctc"
REVISION = "99dd836ea672ee18abc88c7d6bb54fbbd187835b"
CHECKPOINT_SHA256 = "a1f2bab0730eb63eaedcc24f79d23d976a64fdecf86b8cf0ccc5b10bf14126ee"


def transcribe(session, input_name, vocabulary, clip):
    samples = miniaudio.decode(clip, output_format=miniaudio.SampleFormat.FLOAT32,
                               nchannels=1, sample_rate=16000)
    wave = np.asarray(samples.samples, dtype=np.float32)
    seconds = round(wave.size / 16000, 3)
    if not wave.size or not np.any(wave):
        return "", seconds
    # Preserve the acoustic features of short isolated words through CTC decoding.
    wave = np.pad(wave, (2400, 2400))
    wave = (wave - wave.mean()) / np.sqrt(wave.var() + 1e-7)
    tokens = session.run(None, {input_name: wave[None, :]})[0][0].argmax(axis=1)
    words = [vocabulary[token] for index, token in enumerate(tokens)
             if token != 0 and (not index or token != tokens[index - 1])]
    return "".join(words), seconds


def write_report(path, results):
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps({"model": MODEL, "revision": REVISION, "rows": list(results.values())},
                               ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("audio_dir", type=Path)
    parser.add_argument("model_dir", type=Path)
    parser.add_argument("report", type=Path)
    parser.add_argument("--watch-count", type=int, help="continue until this many MP3 files have been scanned")
    args = parser.parse_args()
    args.report.parent.mkdir(parents=True, exist_ok=True)
    checkpoint = args.model_dir / "model.int8.onnx"
    with checkpoint.open("rb") as source:
        if hashlib.file_digest(source, "sha256").hexdigest() != CHECKPOINT_SHA256:
            raise ValueError("unexpected acoustic checkpoint")
    vocabulary = {index: token for token, index in json.loads(
        (args.model_dir / "vocab.json").read_text(encoding="utf-8")).items()}
    if vocabulary.get(0) not in ("PAD", "[PAD]"):
        raise ValueError("unexpected CTC vocabulary")
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(checkpoint), sess_options=options, providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    results = {}
    if args.report.exists():
        old = json.loads(args.report.read_text(encoding="utf-8"))
        if old.get("revision") == REVISION:
            results = {row["sha256"]: row for row in old["rows"] if not row.get("error")}

    def work(path):
        clip = path.read_bytes()
        sha = hashlib.sha256(clip).hexdigest()
        if sha in results:
            return results[sha]
        try:
            kana, seconds = transcribe(session, input_name, vocabulary, clip)
            return {"sha256": sha, "transcript": kana, "seconds": seconds}
        except Exception as error:
            return {"sha256": sha, "transcript": "", "error": type(error).__name__}

    inspected = set()
    last = time.monotonic()
    with ThreadPoolExecutor(max_workers=4) as pool:
        while True:
            pending = sorted(set(args.audio_dir.glob("*.mp3")) - inspected)
            for offset in range(0, len(pending), 24):
                block = pending[offset:offset + 24]
                for row in pool.map(work, block):
                    results[row["sha256"]] = row
                inspected.update(block)
                last = time.monotonic()
                write_report(args.report, results)
                print(f"{len(inspected)} 音频已识别 / {sum(bool(row.get('error')) for row in results.values())} 解码或识别异常", flush=True)
            if not args.watch_count or len(inspected) >= args.watch_count:
                write_report(args.report, results)
                return
            if time.monotonic() - last > 360:
                raise TimeoutError("六分钟没有收到新 MP3，已保留可继续使用的识别结果")
            time.sleep(2)


if __name__ == "__main__":
    main()
