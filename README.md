# live-mocap

**English** · [中文](README.zh.md)

[![test](https://github.com/Paradox07127/live-mocap/actions/workflows/test.yml/badge.svg)](https://github.com/Paradox07127/live-mocap/actions/workflows/test.yml)
[![code: Apache-2.0](https://img.shields.io/badge/code-Apache--2.0-blue)](LICENSE)
[![body model: non-commercial](https://img.shields.io/badge/body_model-non--commercial-c1121f)](THIRD_PARTY.md)

Live motion capture from a video or a camera, on your own Mac or Windows PC: body, fingers and expression of one person, and it stays with that person when others are in view.

![Left, a man rolls a glass ball over his hands, with the skeleton drawn over him down to the fingers. Right, a robot in 3D does the same, slowly turned, with each hand shown larger.](docs/media/hands.gif)

*The page at work on a Mac, at the speed of the video. Picture: [Vincent TCHENG CHANG](https://commons.wikimedia.org/wiki/File:Balle_contact_012_-_contact_juggling.webm), CC BY 3.0. The legs are out of the picture, so they are the model’s guess.*

![Two men in a sports hall knock clubs out of each other’s hands before a seated crowd. The marked corners stay on the one in the blue shirt while the two pass in front of each other.](docs/media/follow.gif)

*Two players, a crowd behind them, a moving camera and a cut in the middle: it stays with the same man for these 10 seconds. Later in the same video it does not, see [Limits](#limits). Picture: [Luke Burrage](https://commons.wikimedia.org/wiki/File:Combat_juggling_Berlin-2011.webm), CC BY 3.0.*

## What it does

- Reads 70 points of the body and both hands in 3D, the gaze, blinks, mouth and mood of the face, and which foot is on the ground.
- Shows them live, drawn over the picture and as a robot that does the same in 3D, with the time each frame took.
- Follows one person among several. Click somebody else on the page to follow them.
- Processes a whole video, up to 60 seconds and 256 MB, into a motion file you can download.
- Keeps the video on your computer. Everything listens on `127.0.0.1` only.

The models are not ours. [InstantHMR](https://github.com/Naturalpad-studio/InstantHMR) reads the body, [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) finds people and [MediaPipe](https://github.com/google-ai-edge/mediapipe) reads the face. Ours are the setup for both systems, the live service, the rules that keep it on one person, and the page.

## Quick start

With Python 3.12 on a Mac:

```bash
git clone https://github.com/Paradox07127/live-mocap
cd live-mocap
python3.12 mocap/setup_mac.py runtime
python3.12 demo.py
```

On Windows. These steps follow the code; this version has not been run on Windows yet:

```bat
git clone https://github.com/Paradox07127/live-mocap
cd live-mocap
py -3.12 mocap\setup_windows.py runtime
py -3.12 demo.py
```

The setup lists what it downloads and asks before it starts. `demo.py` starts the service and opens <http://127.0.0.1:48941>. Without the setup it still shows the page, with a recorded example. To remove everything, delete the `runtime` folder.

![The page with its recorded example](docs/media/page.en.png)

### The motion file

```python
import numpy as np
motion = np.load('clip.npz')
motion['fps']            # 30
motion['joints3d']       # (frames, 70, 3): metres, x to the right of the picture, y up, z towards the camera
motion['foot_contacts']  # (frames, 4): left, left, right, right; 1 while the foot is on the ground
```

The points are numbered as in InstantHMR’s [`skeleton.py`](https://github.com/Naturalpad-studio/InstantHMR/blob/6b187eada5cf1deac6a2eaa1a85edcad7bfba660/instanthmr/skeleton.py).

### From your own program

Programs talk to the service on port 48942 directly. It refuses requests that a web page makes.

- `GET /v1/health`
- `POST /v1/analyze?ext=mp4&max_seconds=15`, with the video as the body, answers with the motion file.
- `GET /v1/stream` is a WebSocket. Send `{"face": true, "joints2d": true}` once. Then send each picture as one binary message: five little-endian doubles (seconds since the picture before, then the left, top, right and bottom of the part it shows, as fractions) and the JPEG. Send the next when the answer has come. The part `0, 0, 1, 1` means a picture of a whole screen: the service then looks for a video inside it. For an ordinary picture leave out its last line of pixels and send `0, 0, 1, (height - 1) / height`.

[`tools/stream_video.py`](tools/stream_video.py) is a short client.

## How it works

```mermaid
flowchart LR
  A["Newest picture<br/>of the video"] --> B["YOLOX<br/>finds everybody"]
  B --> C["Our rules<br/>settle on one person"]
  C --> D["InstantHMR<br/>body and fingers"]
  C --> E["MediaPipe<br/>expression"]
  D --> F["Take the shaking out,<br/>find feet on the ground"]
  F --> G["Pose"]
  E --> G
  G -. "where the person was" .-> C
```

**Never behind.** The page sends the newest picture and only then waits for its pose. Pictures that come meanwhile are skipped, so nothing queues.

**The same person.** The detector finds people afresh in every picture and does not know who is who. If you take the highest score each time, the skeleton jumps between people. These rules are in [`mocap/backend_instant.py`](mocap/backend_instant.py), `_detect_person` and `_find_person`:

- Somebody counts only if they overlap the place where the person was by at least 0.2.
- Between several, the detector’s score (to the power of 0.25), the overlap and how much the picture changed inside the box are multiplied. An onlooker who stands still rarely takes over.
- The person already followed may score as low as 0.05, because people who are upside down or blurred do. A new one needs 0.30.
- When the person is gone, it waits 1 second before it takes somebody else.
- When the whole picture changes at once, that is a cut, and it chooses again right away.

**Steady.** The model looks at each picture alone, so its answer trembles even when the person stands still. [`mocap/smoothing.py`](mocap/smoothing.py) takes that out:

- A [One Euro filter](https://gery.casiez.net/1euro/) smooths each joint's angle: strongly while it is slow, little while it is fast. The way the body faces is smoothed as one rotation, since its three angles jump together when somebody turns.
- When the body seems to turn right round between two pictures, the pose before is kept for 0.12 seconds, until it is clear that it did.
- Legs outside the picture are a guess that changes with every picture. They move only slowly.
- In a whole video each pose is smoothed from both sides, which adds no delay. Live, movements come 30 to 40 ms later.

Unsteadiness, as the change of the step from one picture to the next, in millimetres. It is never 0, because real movements change speed too:

| | Head | Wrists |
|---|---|---|
| One person close up: before / live / whole video | 41 / 20 / 7 | 43 / 23 / 10 |
| Two jugglers, fast: before / live / whole video | 34 / 19 / 12 | 70 / 49 / 32 |

2026-12-24, the two videos at the top. "Before" is InstantHMR's own filter.

**Two systems.** Both use the same four model files and the same code, run by ONNX Runtime: through Core ML on a Mac, through CUDA on Windows. Core ML compiles the models once, which can take over a minute, so the setup does that. On Windows, the graphics card’s commands for one frame are recorded once and replayed.

## Measured speed

| Computer | Pictures | P50 | P95 | Date |
|---|---|---|---|---|
| Mac, M5 Max, Core ML | one person close up, 480p | 20.9 to 23.7 ms | 22.6 to 26.2 ms | 2026-12-24 |
| Mac, M5 Max, Core ML | two players and a crowd, 720p | 19.3 to 19.8 ms | 20.8 to 23.4 ms | 2026-12-24 |
| Windows, RTX 3070, CUDA | at most 640 pixels wide or high | 14.8 to 15.1 ms | not written down | 2026-12-21, not measured again |

Per picture, from sending the JPEG to having body, fingers and expression, over three rounds. The page’s own work comes on top.

Conditions, raw output and older figures are in [docs/measurements.md](docs/measurements.md). We have not measured how accurate the poses are; InstantHMR’s own [README](https://github.com/Naturalpad-studio/InstantHMR#readme) reports that for its models.

## Requirements and download size

| | Mac | Windows |
|---|---|---|
| Computer | Apple silicon, macOS 15 or newer | NVIDIA card, driver 580 or newer |
| Python | 3.12 | 3.12 |
| Disk after the setup | 0.9 GB, measured 2026-12-24 | about 4.5 GB, measured 2026-12-21, not again since |

| Download | Size | From | Licence |
|---|---|---|---|
| this repository | about 12 MB, most of it the pictures above | GitHub | Apache-2.0 |
| `instanthmr-medium-fit1.onnx` | 83.2 MB | [Hugging Face](https://huggingface.co/momolesang/InstantHMR) | SAM License, non-commercial use only |
| `mhr-body.onnx` | 12.7 MB | [Hugging Face](https://huggingface.co/momolesang/InstantHMR) | SAM License |
| `yolox_tiny.onnx` | 20.2 MB | [GitHub](https://github.com/Megvii-BaseDetection/YOLOX/releases/tag/0.1.1rc0) | Apache-2.0 |
| `face_landmarker.task` | 3.8 MB | [Google](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) | Apache-2.0 |
| Python packages | the rest | PyPI; PyTorch on Windows | [THIRD_PARTY.md](THIRD_PARTY.md) |
| a package that needs no setup | – | none yet | – |

## Limits

- It follows one person at a time.
- It can still lose the person. In the second video above, the camera swings fast after 10 seconds, that counts as a cut, and at 12.9 seconds it changes to the other player.
- It does not read how near the person is: walking towards the camera or away from it does not show in the 3D motion.
- In dark or blurred pictures it still shakes now and then, and can take a front for a back.
- What is hidden or out of the picture is the model’s guess. Fingers are approximate, and a small face gives no expression.
- The motion file has no expression in it, and animation programs do not open it directly.
- Processing a whole video picks the person itself; your click has no effect on it.
- The live path was tried with video files and with a video in place of the camera. A real camera has not been tried yet.

## Licence and sources

Our code is under the [Apache License 2.0](LICENSE). **The body model’s weights are for non-commercial use only.** None of the models are in this repository; the setup downloads them from their publishers. [THIRD_PARTY.md](THIRD_PARTY.md) lists every model, package and video with its version and licence.

This project is not affiliated with InstantHMR, YOLOX, MediaPipe or the makers of the videos.

### Tests

They need no graphics card and no models:

```bash
python3.12 -m pip install numpy==2.5.5 websockets==15.0.1
python3.12 -m unittest discover -s mocap/tests
python3.12 -m unittest discover -s tests
```

## Citation

If you use the poses in your work, cite the models that make them; [InstantHMR](https://github.com/Naturalpad-studio/InstantHMR#readme) says how it wants to be cited. For this repository:

```bibtex
@software{live_mocap_2026,
  title = {live-mocap: live motion capture on Mac and Windows},
  year  = {2026},
  url   = {https://github.com/Paradox07127/live-mocap}
}
```
