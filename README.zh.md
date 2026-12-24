# live-mocap

[English](README.md) · **中文**

[![test](https://github.com/Paradox07127/live-mocap/actions/workflows/test.yml/badge.svg)](https://github.com/Paradox07127/live-mocap/actions/workflows/test.yml)
[![代码：Apache-2.0](https://img.shields.io/badge/code-Apache--2.0-blue)](LICENSE)
[![身体模型：限非商业使用](https://img.shields.io/badge/body_model-non--commercial-c1121f)](THIRD_PARTY.md)

在你自己的 Mac 或 Windows 电脑上，从视频或摄像头实时动捕：读出一个人的身体、手指和表情；画面里有别人时，也跟住这个人。

![左边，一个人让玻璃球在手上滚动，骨架叠在他身上，细到手指。右边是一个 3D 机器人，做着同样的动作，慢慢转动，两只手另外放大显示。](docs/media/hands.gif)

*页面在 Mac 上真实运行，按视频原速录制。画面：[Vincent TCHENG CHANG](https://commons.wikimedia.org/wiki/File:Balle_contact_012_-_contact_juggling.webm)，CC BY 3.0。画面里没有腿，所以腿是模型猜的。*

![体育馆里，两个人在坐满观众的场地中间互相打掉对方手里的棒子。两人前后交错时，标记的边角一直框着穿蓝衣服的人。](docs/media/follow.gif)

*两个选手、身后一圈观众、移动的镜头，中间还切了一次：这 10 秒里跟的一直是同一个人。同一段视频再往后就跟错了，见[限制](#限制)。画面：[Luke Burrage](https://commons.wikimedia.org/wiki/File:Combat_juggling_Berlin-2011.webm)，CC BY 3.0。*

## 它能做什么

- 读出身体和双手一共 70 个点的 3D 位置，脸上的视线、眨眼、口型和情绪，还有哪只脚踩着地。
- 实时显示：骨架叠在画面上，旁边的 3D 机器人做同样的动作，还有每帧用了多少时间。
- 有好几个人时只跟一个。在页面上点另一个人，就改跟他。
- 处理一整段视频，最多 60 秒、256 MB，算完可以下载动作文件。
- 视频不离开你的电脑。所有东西都只在 `127.0.0.1` 上。

模型不是我们做的。[InstantHMR](https://github.com/Naturalpad-studio/InstantHMR) 认身体，[YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) 找人，[MediaPipe](https://github.com/google-ai-edge/mediapipe) 读表情。我们做的是两个系统上的安装、实时服务、跟住同一个人的规则，还有这个页面。

## 快速开始

Mac，要有 Python 3.12：

```bash
git clone https://github.com/Paradox07127/live-mocap
cd live-mocap
python3.12 mocap/setup_mac.py runtime
python3.12 demo.py
```

Windows。步骤照代码写成，还没有在 Windows 上跑过这个版本：

```bat
git clone https://github.com/Paradox07127/live-mocap
cd live-mocap
py -3.12 mocap\setup_windows.py runtime
py -3.12 demo.py
```

安装脚本会先列出要下载什么，问过你才开始。`demo.py` 启动服务，并打开 <http://127.0.0.1:48941>。没有安装时它也能打开页面，播放录好的示例。想全部删掉，删除 `runtime` 文件夹就行。

![页面和它自带的示例](docs/media/page.zh.png)

### 动作文件

```python
import numpy as np
motion = np.load('clip.npz')
motion['fps']            # 30
motion['joints3d']       # (帧数, 70, 3)：单位米，x 朝画面右边，y 朝上，z 朝向镜头
motion['foot_contacts']  # (帧数, 4)：左、左、右、右；脚踩着地时是 1
```

点的编号和 InstantHMR 的 [`skeleton.py`](https://github.com/Naturalpad-studio/InstantHMR/blob/6b187eada5cf1deac6a2eaa1a85edcad7bfba660/instanthmr/skeleton.py) 一样。

### 在你自己的程序里用

程序可以直接连 48942 端口上的服务。网页发来的请求它一律拒绝。

- `GET /v1/health`
- `POST /v1/analyze?ext=mp4&max_seconds=15`，正文放视频，返回动作文件。
- `GET /v1/stream` 是 WebSocket。先发一次 `{"face": true, "joints2d": true}`。之后每帧发一条二进制消息：五个小端双精度数（离上一帧的秒数，再加这张图在整个画面里的左、上、右、下，用比例表示），后面接 JPEG。收到回答再发下一帧。`0, 0, 1, 1` 表示这是整个屏幕的画面，服务会先在里面找视频窗口。普通画面请去掉最后一行像素，发 `0, 0, 1, (高 - 1) / 高`。

[`tools/stream_video.py`](tools/stream_video.py) 是一个很短的例子。

## 怎么做到的

```mermaid
flowchart LR
  A["视频里<br/>最新的一帧"] --> B["YOLOX<br/>找出所有人"]
  B --> C["我们的规则<br/>认准一个人"]
  C --> D["InstantHMR<br/>身体和手指"]
  C --> E["MediaPipe<br/>表情"]
  D --> F["去掉抖动，<br/>判断哪只脚踩地"]
  F --> G["姿态"]
  E --> G
  G -. "这个人上一帧在哪" .-> C
```

**不积压。** 页面发出最新的一帧，等到它的姿态再发下一帧。这期间来的画面直接跳过，所以不会越排越长。

**同一个人。** 检测器每帧都重新找一遍人，不知道谁是谁。每次都取分数最高的，骨架就会在几个人之间跳。规则写在 [`mocap/backend_instant.py`](mocap/backend_instant.py) 的 `_detect_person` 和 `_find_person`：

- 和这个人上一帧的位置重叠至少 0.2 的才算数。
- 有好几个时，把检测分数的 0.25 次方、重叠多少、框里的画面变了多少乘起来比。站着不动的观众不容易抢走。
- 人倒立或画面糊掉时分数很低，所以对已经跟着的人，分数到 0.05 就行；新的人要 0.30。
- 人不见了，等 1 秒再换别人。
- 画面突然整个变了，就当作切了镜头，立刻重新选。

**不抖。** 模型每次只看一张图，所以人站着不动，它给出的姿势也会微微发颤。[`mocap/smoothing.py`](mocap/smoothing.py) 把抖动去掉：

- 每个关节的角度用 [One Euro 滤波](https://gery.casiez.net/1euro/)平滑：动得慢时滤得多，动得快时滤得少。身体的朝向当成一个整体的旋转来平滑，因为人转身时它的三个角会一起跳。
- 身体在两帧之间像是突然转了个身时，先保持原来的姿势 0.12 秒，确认是真的再跟上。
- 画面外的腿是猜的，每帧都不一样，所以只让它们慢慢动。
- 处理整段视频时，前后两个方向一起平滑，没有延迟。实时的时候，动作会晚 30 到 40 毫秒。

抖动的大小：相邻两帧之间位移的变化，单位毫米。它不会是 0，因为真实动作的速度也在变：

| | 头 | 手腕 |
|---|---|---|
| 一个人，近景：以前 / 实时 / 整段 | 41 / 20 / 7 | 43 / 23 / 10 |
| 两个抛棒选手，动作很快：以前 / 实时 / 整段 | 34 / 19 / 12 | 70 / 49 / 32 |

2026-12-24，用最上面那两段视频测的。“以前”是 InstantHMR 自带的滤波。

**两个系统。** 两边用同样的 4 个模型文件和同一份代码，由 ONNX Runtime 运行：Mac 上走 Core ML，Windows 上走 CUDA。Core ML 第一次要编译模型，可能超过一分钟，所以安装时就做掉。Windows 上，一帧的显卡指令只录一次，之后重放。

## 实测速度

| 电脑 | 画面 | P50 | P95 | 日期 |
|---|---|---|---|---|
| Mac，M5 Max，Core ML | 一个人，近景，480p | 20.9–23.7 ms | 22.6–26.2 ms | 2026-12-24 |
| Mac，M5 Max，Core ML | 两个选手和观众，720p | 19.3–19.8 ms | 20.8–23.4 ms | 2026-12-24 |
| Windows，RTX 3070，CUDA | 长边最多 640 像素 | 14.8–15.1 ms | 没有记录 | 2026-12-21，没有重测 |

每帧的时间，从发出 JPEG 到拿到身体、手指和表情，各测三轮。页面自己取画面和绘制的时间另算。

条件、原始输出和以前的数字见 [docs/measurements.md](docs/measurements.md)。姿态准不准，我们没有测过；InstantHMR 自己的 [README](https://github.com/Naturalpad-studio/InstantHMR#readme) 里有它各个模型的成绩。

## 系统要求和下载大小

| | Mac | Windows |
|---|---|---|
| 电脑 | Apple 芯片，macOS 15 以上 | NVIDIA 显卡，驱动 580 或更新 |
| Python | 3.12 | 3.12 |
| 装好后占硬盘 | 0.9 GB，2026-12-24 实测 | 约 4.5 GB，2026-12-21 实测，之后没有重测 |

| 下载 | 大小 | 从哪里下 | 许可 |
|---|---|---|---|
| 本仓库 | 约 12 MB，大部分是上面的图 | GitHub | Apache-2.0 |
| `instanthmr-medium-fit1.onnx` | 83.2 MB | [Hugging Face](https://huggingface.co/momolesang/InstantHMR) | SAM License，只许非商业使用 |
| `mhr-body.onnx` | 12.7 MB | [Hugging Face](https://huggingface.co/momolesang/InstantHMR) | SAM License |
| `yolox_tiny.onnx` | 20.2 MB | [GitHub](https://github.com/Megvii-BaseDetection/YOLOX/releases/tag/0.1.1rc0) | Apache-2.0 |
| `face_landmarker.task` | 3.8 MB | [Google](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker) | Apache-2.0 |
| Python 依赖 | 其余部分 | PyPI；Windows 还有 PyTorch | [THIRD_PARTY.md](THIRD_PARTY.md) |
| 免安装的发布包 | – | 还没有 | – |

## 限制

- 一次只跟一个人。
- 仍然会跟错。上面第二段视频里，10 秒以后镜头甩得很快，被当成切镜头；到 12.9 秒改跟了另一个选手。
- 读不出人离镜头多远：朝镜头走近或走远，3D 动作里看不出来。
- 画面暗或糊的时候，偶尔还会抖，也可能把正面认成背面。
- 被挡住或出了画面的部分是模型猜的。手指只是大概，脸太小时读不到表情。
- 动作文件里没有表情，动画软件也不能直接打开它。
- 处理整段时由程序自己选人，你点的人不起作用。
- 实时这一路用视频文件试过，也用视频冒充摄像头试过。真的摄像头还没有试。

## 许可和来源

我们的代码用 [Apache License 2.0](LICENSE)。**身体模型的权重只许非商业使用。** 模型都不在本仓库里，由安装脚本从各自的发布者那里下载。每个模型、依赖和视频的版本与许可都列在 [THIRD_PARTY.md](THIRD_PARTY.md)。

本项目和 InstantHMR、YOLOX、MediaPipe 以及视频作者都没有隶属关系。

### 测试

不要显卡，也不要模型：

```bash
python3.12 -m pip install numpy==2.5.5 websockets==15.0.1
python3.12 -m unittest discover -s mocap/tests
python3.12 -m unittest discover -s tests
```

## 引用

如果你的工作用到了这些姿态，请引用产生它们的模型；[InstantHMR](https://github.com/Naturalpad-studio/InstantHMR#readme) 写了怎么引用它。引用本仓库：

```bibtex
@software{live_mocap_2026,
  title = {live-mocap: live motion capture on Mac and Windows},
  year  = {2026},
  url   = {https://github.com/Paradox07127/live-mocap}
}
```
