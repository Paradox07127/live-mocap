#!/usr/bin/env python3
"""Sends a video through the live interface of a running service, as the page does, and prints how long each picture took.

usage: runtime/venv/bin/python3 tools/stream_video.py VIDEO [--start S] [--seconds S] [--rounds N] [--port 48942] [--example web/example.json]
Every picture is sent, one after the other, at most 960 pixels on its longer side, as JPEG at quality 85. The time is from
sending the JPEG to having the pose; the first 15 pictures of a round are left out. --example keeps the last round's poses
as the recording the page plays when no service is there; it holds no picture.
"""
import argparse
import json
from pathlib import Path
import struct
import time

import cv2
import numpy as np
from websockets.sync.client import connect

LONG_SIDE = 960
SKIPPED = 15
FACE = ('gaze_x', 'gaze_y', 'blink_l', 'blink_r', 'vowel_a', 'vowel_o', 'vowel_u', 'vowel_i', 'vowel_e', 'happy', 'surprised', 'angry', 'sad')


def pictures(path, start, seconds):
    """(fps, width / height, JPEGs) of the part of the video."""
    video = cv2.VideoCapture(str(path))
    fps, jpegs, shape = video.get(cv2.CAP_PROP_FPS), [], None
    first = round(start * fps)
    for index in range(first + round(seconds * fps)):
        ok, picture = video.read()
        if not ok:
            break
        if index < first:
            continue
        shape = picture.shape
        scale = min(1.0, LONG_SIDE / max(shape[:2]))
        small = cv2.resize(picture[:-1], None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
        jpegs.append(cv2.imencode('.jpg', small, [cv2.IMWRITE_JPEG_QUALITY, 85])[1].tobytes())
    return fps, shape, jpegs


def send(port, fps, height, jpegs):
    """[(answer, milliseconds)] of the pictures on one new stream."""
    # All but the last row of pixels, as web/app.js grab() says.
    head = struct.pack('<5d', 1 / fps, 0, 0, 1, (height - 1) / height)
    answers = []
    with connect(f'ws://127.0.0.1:{port}/v1/stream', compression=None, proxy=None) as stream:
        stream.send('{"face": true, "joints2d": true}')
        for jpeg in jpegs:
            start = time.perf_counter()
            stream.send(head + jpeg)
            answer = json.loads(stream.recv(timeout=120))
            answers.append((answer, (time.perf_counter() - start) * 1000))
            if 'error' in answer:
                raise SystemExit(f'the service answered {answer}')
    return answers


def example(fps, shape, answers):
    frames = []
    for answer, ms in answers:
        if not answer['detected_person']:
            raise SystemExit('an example needs a person in every picture')
        face = [round(answer['face_semantic'][name] * 100) for name in FACE] if answer['detected_face'] else None
        frames.append([np.round(np.array(answer['joints3d']) * 1000).astype(int).ravel().tolist(),
                       np.round(np.array(answer['joints2d']) * 1000).astype(int).ravel().tolist(),
                       face, [int(c) for c in answer['foot_contacts']], round(ms), round(answer['analyze_ms'])])
    return {'fps': round(fps), 'aspect': round(shape[1] / shape[0], 4), 'frames': frames}


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('video', type=Path)
    p.add_argument('--start', type=float, default=0.0)
    p.add_argument('--seconds', type=float, default=10.0)
    p.add_argument('--rounds', type=int, default=1)
    p.add_argument('--port', type=int, default=48942)
    p.add_argument('--example', type=Path)
    args = p.parse_args()
    fps, shape, jpegs = pictures(args.video, args.start, args.seconds)
    print(f'{len(jpegs)} pictures, {shape[1]}x{shape[0]} at {fps:.2f} fps, JPEG {np.mean([len(j) for j in jpegs]) / 1000:.0f} KB on average')
    for number in range(args.rounds):
        answers = send(args.port, fps, shape[0], jpegs)
        ms = np.array([ms for _, ms in answers[SKIPPED:]])
        model = np.array([a['analyze_ms'] for a, _ in answers[SKIPPED:]])
        print(f'round {number + 1}: P50 {np.percentile(ms, 50):.1f} ms, P95 {np.percentile(ms, 95):.1f} ms; in the service P50 {np.percentile(model, 50):.1f}, '
              f'P95 {np.percentile(model, 95):.1f}; person in {sum(a["detected_person"] for a, _ in answers)}, '
              f'face in {sum(a["detected_face"] for a, _ in answers)}, new person {sum(a.get("new_person", False) for a, _ in answers)} times')
    if args.example:
        args.example.write_text(json.dumps(example(fps, shape, answers), separators=(',', ':')) + '\n', encoding='utf-8')
        print(f'{args.example}: {args.example.stat().st_size / 1000:.0f} KB')


if __name__ == '__main__':
    main()
