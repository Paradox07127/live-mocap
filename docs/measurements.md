# Measurements

All times are per picture in milliseconds, from sending the JPEG to having the pose: decoding, finding people, body and fingers, expression, and the answer over the WebSocket. P50 is the time half of the pictures did not exceed, P95 the time 95% did not exceed. The first 15 pictures of a round are left out.

They do not include what the page adds: taking the picture from the video, making the JPEG and drawing. The page shows that whole time as “Time per frame”.

## Mac, 2026-12-24

MacBook with Apple M5 Max, 36 GB, macOS 27.3.1, on mains power. Core ML, ONNX Runtime 1.26.0. No other graphics work was queued on the machine; other programs were running (load average 8 to 10). Pictures at most 960 pixels on the longer side, JPEG quality 85, expression on, three rounds each.

| Video | Round | P50 | P95 | of it in the service, P50 / P95 |
|---|---|---|---|---|
| `web/example.webm`, 178 pictures, 854x480, one person close up, a face in 153 | 1 | 23.7 | 26.2 | 22.5 / 24.9 |
| | 2 | 21.7 | 23.4 | 20.5 / 22.2 |
| | 3 | 20.9 | 22.6 | 19.8 / 21.5 |
| [Combat juggling Berlin-2011](https://commons.wikimedia.org/wiki/File:Combat_juggling_Berlin-2011.webm), the first 250 pictures, 1280x720, two players and a crowd, a face in 6 | 1 | 19.8 | 23.4 | 18.6 / 22.0 |
| | 2 | 19.3 | 21.0 | 18.1 / 19.7 |
| | 3 | 19.4 | 20.8 | 18.2 / 19.5 |

The commands, with the service running:

```bash
runtime/venv/bin/python3 tools/stream_video.py web/example.webm --rounds 3
runtime/venv/bin/python3 tools/stream_video.py combat.webm --seconds 10 --rounds 3
```

An earlier try the same day, with other heavy work on the machine (load average 20 to 30), gave P50 22.7 to 27.8 and P95 up to 57.2 on two other videos. A busy computer is slower.

These times are from before the smoothing of `mocap/smoothing.py`, which adds 0.3 ms per picture.

The setup took 0.9 GB: 408 MB of packages, 120 MB of models, 317 MB that Core ML made of them, 9 MB of InstantHMR’s code.

## Windows, 2026-12-21, not measured again

GeForce RTX 3070 8 GB, Ryzen 9 9950X3D, `onnxruntime-gpu` 1.32.0. Measured with the version of that day, inside the desktop app’s own repository, which is not public; there is no raw output here. The pictures were smaller, at most 640 pixels, and P95 was not written down.

| Version | P50, three rounds |
|---|---|
| with the rules that stay with one person, and the recorded CUDA graph | 14.8 / 14.9 / 15.1 |
| before both | 28.6 / 28.4 / 28.8 |

This repository’s version has not been run on Windows.

## Staying with the same person, 2026-12-21, not measured again

A 17-second street dance with three onlookers close by, started from 6 different moments: the share of pictures in which the box lay on an onlooker fell from 32% to 13% on average when the overlap and the movement were added to the detector’s score. The video is not ours to pass on, so this cannot be repeated from here.

## Steadiness, 2026-12-24

For every joint, the length of `p[t+1] - 2 p[t] + p[t-1]`, averaged over the video, in millimetres at 25 pictures a second. The last row is the unfiltered motion smoothed with a Gaussian of 50 ms, for what of it is real movement.

| | One person close up: head / wrists | Two jugglers: head / wrists |
|---|---|---|
| InstantHMR's own filter | 40.6 / 43.1 | 33.9 / 69.5 |
| Ours, live | 19.9 / 22.5 | 19.3 / 49.3 |
| Ours, whole video | 7.4 / 10.0 | 12.1 / 32.2 |
| The unfiltered motion, smoothed by the Gaussian | 6.8 / 9.0 | 11.7 / 23.7 |

Live, the joints are 30 to 40 ms behind the unfiltered motion (by the best match of the two); the whole video is not behind.

## What we have not measured

How accurate the poses, fingers and expressions are.
