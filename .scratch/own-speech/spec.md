# Spec: The app's own speech

Status: done — committed f8b6d8e (2026-11-30); live runs 9a8dfd3 (checked 2026-12-07).

Written 2026-11-30, after the user asked to make speech on the VM instead of Venice ("ทำเลย").

## Problem Statement

Read aloud and voice samples use Kokoro on Venice. Each call costs Venice credit, and the Venice pool is nearly empty ($0.02 on 2026-11-30). With the pool used up, Read aloud stops working.

## Solution

The app runs Kokoro itself, on the computer it runs on, for English voices. Read aloud and voice samples cost nothing and keep working with no Venice credit. Japanese dubs still go to Venice: Qwen 3 for spoken lines, and Kokoro's Japanese voices for narration.

The model is Kokoro-82M v1.0, the 8-bit ONNX export (`onnx-community/Kokoro-82M-v1.0-ONNX`, `onnx/model_quantized.onnx`, 92 MB), with its `tokenizer.json` and the voice files (`voices/<id>.bin`).

Measured on the live VM on 2026-11-30, with onnxruntime-node 1.31.1 on one core: 8.6 s of speech made in about 7 s. With 1.24.3 the same took 13 s, so the API moves to 1.31.1.

## How it works

- **Model folder:** `SPEECH_MODEL_DIR`. By default it is `models/kokoro` beside the image folder. It holds `model_quantized.onnx`, `tokenizer.json` and `voices/*.bin`.
  - Where the folder or a file is missing, speech goes to Venice as before.
  - A voice is made here only when its `.bin` file is there.
- **Off the main thread:** onnxruntime-node runs a model on the thread that asks, and the event loop stops for the whole run (measured 5 s with no timer tick). So speech is made in a worker thread that lives as long as the API, with one model session and one inference thread. Requests take turns.
- **Text to phonemes:** espeak-ng, through the `phonemizer` package, which runs it as WebAssembly and needs no system install.
  - Each Kokoro voice reads with its own accent: `en-us` for a `a*` voice, `en` (British) for a `b*` voice.
  - The text is cleaned the way kokoro-js does it: quotes, abbreviations, numbers, money and times. Its phoneme fixes are kept too.
- **Long text:** the model reads at most 510 phonemes at once. Longer text is split at sentence ends (or at commas, or between words), and the pieces are read in turn and joined into one audio file.
- **Audio:** MP3 at 24 kHz mono, 64 kbps, encoded in the worker with `@breezystack/lamejs` (plain JavaScript, so it runs the same on the VM's ARM). Read aloud stores and serves `audio/mpeg`, so nothing changes downstream.
- **Voices:** `speechVoices()` lists the English voices that have files here. Without the model it lists Venice's, as before.
- **Usage:** a call made here is recorded as model `kokoro`, host `local`, $0.

## Credit

- Read aloud and voice samples refuse a new call with the Venice pool used up only when that call would go to Venice.
- The gateway answers `speechIsFree({ voice, model })`. It is true when the call would be made here.

## Out of scope

- Japanese voices and Qwen 3 dubs (they stay on Venice).
- Changing which voices a Story uses.
