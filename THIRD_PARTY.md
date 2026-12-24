# Third-party code, models and material

Our own code is under the [Apache License 2.0](LICENSE). This project is not affiliated with, endorsed by or sponsored by any of the projects below.

None of the models and none of the packages are in this repository. The setup scripts download them from their publishers to your computer.

## Models

| File | What it does | From | Version | Licence |
|---|---|---|---|---|
| `instanthmr-medium-fit1.onnx`, 83,175,072 bytes | body and fingers in 3D | [momolesang/InstantHMR](https://huggingface.co/momolesang/InstantHMR) on Hugging Face | revision `fcde80ffe1181c946ef99251484c80083e8faede` | [SAM License](https://github.com/Naturalpad-studio/InstantHMR/blob/6b187eada5cf1deac6a2eaa1a85edcad7bfba660/LICENSE-SAM), and its publisher allows **non-commercial use only** |
| `mhr-body.onnx`, 12,676,712 bytes | joint positions from the body's parameters | the same | the same | the same SAM License. The body model inside it is Meta's [MHR](https://github.com/facebookresearch/MHR), Apache-2.0 |
| `yolox_tiny.onnx`, 20,219,662 bytes | finds people | [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) release files | 0.1.1rc0 | Apache-2.0 |
| `face_landmarker.task`, 3,758,596 bytes | facial expression | [MediaPipe](https://github.com/google-ai-edge/mediapipe) models at Google | float16, version 1 | Apache-2.0 |

The SAM License also forbids some uses, military ones among them. Read it before you use the models.

The setup checks the two InstantHMR files against the sha256 Hugging Face lists. The publishers of the other two give none.

## Code

| Package | Version | Licence |
|---|---|---|
| [InstantHMR](https://github.com/Naturalpad-studio/InstantHMR), its Python code | commit `6b187eada5cf1deac6a2eaa1a85edcad7bfba660` | Apache-2.0; parts of its `training/` folder, which we do not use, are under the SAM License |
| MediaPipe | 1.3.0 | Apache-2.0 |
| ONNX Runtime | 1.26.0 on a Mac, `onnxruntime-gpu` 1.32.0 on Windows | MIT |
| OpenCV (`opencv-contrib-python`) | 5.1.0.95 | Apache-2.0; see FFmpeg below |
| NumPy | 2.5.5 | BSD-3-Clause and others it lists |
| websockets | 15.0.1 | BSD-3-Clause |
| PyTorch, Windows only, for the CUDA libraries it brings | 2.15.0 | BSD-3-Clause; the NVIDIA libraries are under the [CUDA EULA](https://docs.nvidia.com/cuda/eula/) |

These bring absl-py, certifi, cffi, contourpy, cycler, flatbuffers, fonttools, kiwisolver, matplotlib, packaging, pillow, protobuf, pycparser, pyparsing, python-dateutil, sounddevice and tzdata with them, and on Windows also what PyTorch needs. The exact versions and checksums are in `mocap/requirements-*.lock`; each package installs its licence beside itself.

### FFmpeg in OpenCV

OpenCV's package contains FFmpeg, which reads the video files. We asked the libraries in the Mac package themselves (`avcodec_license()` and the like, 2026-12-24): FFmpeg 9.0.2, **LGPL version 2.1 or later**, built without the GPL parts, as shared libraries beside `cv2`. OpenCV's `LICENSE-3RD-PARTY.txt` in the package has the full text. We have not looked into the Windows package.

This repository does not contain FFmpeg, so it passes on no copy of it. Whoever packs OpenCV into an installer does, and has to meet the LGPL's terms.

## Videos

Both are on Wikimedia Commons under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), taken from YouTube, where Commons has reviewed the licence. We cut them, removed the sound and drew skeletons over them. Their authors have nothing to do with this project.

| In this repository | Taken from | Author |
|---|---|---|
| `web/example.webm`, `docs/media/hands.gif`, `docs/media/page.en.png`, `docs/media/page.zh.png` | 11.4 to 18.6 s of [Balle contact 012 - contact juggling](https://commons.wikimedia.org/wiki/File:Balle_contact_012_-_contact_juggling.webm) | Vincent TCHENG CHANG |
| `docs/media/follow.gif` | 0 to 9.8 s of [Combat juggling Berlin-2011](https://commons.wikimedia.org/wiki/File:Combat_juggling_Berlin-2011.webm) | Luke Burrage |

`web/example.json` holds the poses this project read from `web/example.webm`, with the non-commercial model above.
