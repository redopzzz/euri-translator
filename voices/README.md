# Telling voices apart

- `voices.js` is used by the page, `worker.js` runs the model, `speakers.js` finds speech and groups voices, `timeline.js` matches the text to the sound.
- `spoken.js` speaks the translation in a man's or a woman's voice, `follow.js` chooses which one, `male-female.js` judges the speaker.
- `voiceprint.onnx`: [3D-Speaker](https://github.com/modelscope/3D-Speaker) CAM++ (`iic/speech_campplus_sv_zh-cn_16k-common`), Apache License 2.0 (`LICENSE-3D-Speaker`). Copied unchanged from the npm package `ptmaker-voiceprint-campplus` 1.0.0, which stores the weights in half precision and adds mean removal and normalization.
- `ort.js` and `ort-wasm-simd-threaded.wasm`: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 (`ort.wasm.bundle.min.mjs`), MIT License, Copyright (c) Microsoft Corporation.
