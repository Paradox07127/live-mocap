import { Space, begin, boxOf, drawFace, drawPicture, placed } from './draw.js';

const $ = id => document.getElementById(id);
const LONG_SIDE = 960;  // of the pictures sent, in pixels, as the service itself makes of a video file
const MAX_BYTES = 256 * 1024 * 1024, EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv', 'avi'], MAX_SECONDS = 60;
const FACE = ['blink_l', 'blink_r', 'vowel_a', 'vowel_o', 'vowel_u', 'vowel_i', 'vowel_e', 'happy', 'surprised', 'angry', 'sad'];
const COMMAND = navigator.userAgent.includes('Windows') ? 'py -3.12 mocap\\setup_windows.py runtime' : 'python3.12 mocap/setup_mac.py runtime';

let language = localStorage.getItem('language') ?? (navigator.language.startsWith('zh') ? 'zh' : 'en');
let service = { state: 'checking' };
let source = null;  // what plays: {kind: 'example' | 'file' | 'camera', stop(), ...}
let message = null;  // [text key, values], shown over the picture
let asked = 0;  // counts what the user opened, so that what loads late knows that something else was opened since
let posed = null;  // what showPose() shows
const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true });
const space = new Space($('space'));

function t(key, values = {}) {
  return TEXT[key][language].replace(/\{(\w+)\}/g, (_, name) => values[name]);
}

function say(key, values) {
  message = key && [key, values];
  $('message').hidden = !key;
  $('message').textContent = key ? t(key, values) : '';
}

// ---- what the page shows

function showPose(pose) {
  const { picture, aspect, joints2d, joints3d, face, contacts } = posed = pose;
  drawPicture($('picture'), picture, aspect, joints2d);
  if (joints3d) space.show(joints3d);
  drawFace($('face'), face);
  for (const name of FACE) $(`face-${name}`).style.width = `${100 * (face?.[name] ?? 0)}%`;
  $('feet').textContent = contacts ? t('feet_down', { left: contacts[0] ? '●' : '○', right: contacts[2] ? '●' : '○' }) : '–';
}

const times = [];
function showSpeed(latency, model) {
  $('latency').textContent = latency === null ? '–' : `${latency.toFixed(0)} ms`;
  $('model-time').textContent = model === null ? '–' : `${model.toFixed(0)} ms`;
  const now = performance.now();
  if (latency === null) times.length = 0; else times.push(now);
  while (times.length && now - times[0] > 1000) times.shift();
  $('rate').textContent = times.length > 1 ? t('per_second', { n: times.length }) : '–';
}

function clear() {
  posed = null;
  begin($('picture'));
  space.clear();
  drawFace($('face'), null);
  for (const name of FACE) $(`face-${name}`).style.width = 0;
  $('feet').textContent = '–';
  showSpeed(null, null);
  showClock(0, 0);
}

function showClock(now, length) {
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  $('seek').value = length ? now / length : 0;
  $('clock').textContent = `${clock(now)} / ${clock(length)}`;
}

function refreshControls() {
  for (const [id, kind] of [['pick-file', 'file'], ['camera', 'camera'], ['example', 'example']]) $(id).setAttribute('aria-pressed', source?.kind === kind);
  const plays = source?.kind === 'example' || source?.kind === 'file' && source.playable;
  $('play').hidden = $('seek').hidden = $('clock').hidden = !plays;
  $('play').textContent = t(source?.paused() ? 'play' : 'pause');
  $('analyze').hidden = source?.kind !== 'file';
  $('analyze').disabled = Boolean(source?.analyzing);
  $('download').hidden = !source?.result;
  $('follow-hint').hidden = !(source?.kind === 'file' && source.playable || source?.kind === 'camera');
  $('status').textContent = t(source?.kind === 'example' ? `example_${service.state}` : `state_${service.state}`, { device: { coreml: 'Core ML', cuda: 'CUDA', cpu: 'CPU' }[service.device] ?? '' }).trim();
}

function setLanguage(to) {
  language = to;
  localStorage.setItem('language', to);
  document.documentElement.lang = to === 'zh' ? 'zh-CN' : 'en';
  for (const element of document.querySelectorAll('[data-t]')) element.innerHTML = t(element.dataset.t);
  $('language').textContent = to === 'zh' ? 'English' : '中文';
  $('language').lang = to === 'zh' ? 'en' : 'zh-CN';
  $('picture').ariaLabel = t('picture_label');
  $('space').ariaLabel = t('space_label');
  $('seek').ariaLabel = t('seek_label');
  $('face').ariaLabel = t('face_label');
  $('face-values').innerHTML = FACE.map(name => `<div><dt>${t(name)}</dt><dd><i id="face-${name}"></i></dd></div>`).join('');
  for (const id of ['measured', 'downloads']) {
    const [head, ...rows] = TABLES[id][to];
    $(id).innerHTML = `<thead><tr>${head.map(cell => `<th scope="col">${cell}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>`;
  }
  if (message) say(...message);
  refreshControls();
}

// ---- the service

async function checkService() {
  try {
    const answer = await fetch('api/status');
    service = answer.ok && answer.headers.get('Content-Type') === 'application/json' ? await answer.json() : { state: 'offline' };
  } catch {
    service = { state: 'offline' };
  }
  refreshControls();
}

/** Whether pictures can be sent; says why when not. */
async function serviceReady() {
  await checkService();
  if (service.state === 'ready') return true;
  say(`need_${service.state}`, { command: COMMAND, log: service.log });
  return false;
}

const encoder = new Worker('encode.js'), waiting = [];  // for their JPEGs, which come in the order they were asked for
encoder.onmessage = ({ data }) => waiting.shift()(data);

/** The canvas as a JPEG. */
async function encode(canvas) {
  const picture = await createImageBitmap(canvas);
  return new Promise(resolve => {
    waiting.push(resolve);
    encoder.postMessage(picture, [picture]);
  });
}

/** One WebSocket to the service, which follows one person: a picture in, a pose back. */
class Stream {
  constructor() {
    this.socket = new WebSocket(`ws://${location.host}/api/stream`);
    this.opened = new Promise((resolve, reject) => {
      this.socket.onopen = () => { this.socket.send('{"face": true, "joints2d": true}'); resolve(); };
      this.socket.onclose = () => { const error = new Error('closed'); reject(error); this.fail?.(error); };
    });
    this.opened.catch(() => {});
    this.socket.onmessage = ({ data }) => {
      const answer = JSON.parse(data);
      if (answer.error) this.fail(new Error(answer.error)); else this.done(answer);
    };
  }

  /** canvas: the part [left, top, right, bottom] of the whole picture; dt: seconds since the picture before. */
  async ask(canvas, dt, part) {
    const jpeg = await encode(canvas);
    await this.opened;
    if (this.socket.readyState !== WebSocket.OPEN) throw new Error('closed');
    const answer = new Promise((resolve, reject) => { this.done = resolve; this.fail = reject; });
    this.socket.send(new Blob([new Float64Array([dt, ...part]), jpeg]));
    return answer;
  }

  close() {
    this.socket.close();
  }
}

/** Calls show(now, frame) at the video's next new picture, once it can be drawn: after a seek the browser announces it earlier. */
function atNextPicture(show) {
  video.requestVideoFrameCallback((now, frame) => {
    if (video.readyState >= 2) show(now, frame);
    else video.addEventListener('canplay', () => show(now, frame), { once: true });
  });
}

/** The video's present picture, all but its last row of pixels: the service takes a whole picture for a window with a video
    somewhere in it, looks for the part that moves and then turns to whoever moves most, whomever the user chose. */
function grab() {
  const w = video.videoWidth, h = video.videoHeight - 1, scale = Math.min(1, LONG_SIDE / Math.max(w, h));
  const picture = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale));
  picture.getContext('2d').drawImage(video, 0, 0, w, h, 0, 0, picture.width, picture.height);
  return { picture, part: [0, 0, 1, h / (h + 1)] };
}

/** [stream, answer] of a new stream that follows whoever stands at (x, y) of the picture, in fractions; null when nobody does. */
async function takePerson(picture, x, y) {
  for (const size of [.5, .85, .3, .16]) {  // of the picture's height: how far away the person is, is not known
    const high = size, wide = Math.min(1, size * .75 * picture.height / picture.width);
    const left = Math.min(1 - wide, Math.max(0, x - wide / 2)), top = Math.min(1 - high, Math.max(0, y - high / 2));
    const cut = new OffscreenCanvas(Math.round(wide * picture.width), Math.round(high * picture.height));
    cut.getContext('2d').drawImage(picture, -left * picture.width, -top * picture.height);
    const stream = new Stream();
    const answer = await stream.ask(cut, 1 / 30, [left, top, left + wide, top + high]);
    if (answer.detected_person) {
      const [x0, y0, x1, y1] = boxOf(answer.joints2d);
      if (x > x0 - .02 && x < x1 + .02 && y > y0 - .02 && y < y1 + .02) return [stream, answer];
    }
    stream.close();
  }
  return null;
}

/** Sends the video's pictures for as long as `self` is the source, one at a time, always the newest. */
async function follow(self) {
  let stream = new Stream(), before = null, seen = false, shown = null, loading = null;
  try {
    while (source === self) {
      const at = await new Promise(resolve => {
        self.wake = () => resolve(null);
        if (self.click) resolve(null);
        else atNextPicture((now, frame) => resolve(self.kind === 'file' ? frame.mediaTime : now / 1000));
      });
      if (source !== self) break;
      if (self.analyzing) { await self.analyzing; continue; }
      const started = performance.now();
      if (at === null) {
        const click = self.click;
        self.click = null;
        if (!click || !shown) continue;
        const taken = await takePerson(shown.picture, click.x, click.y);
        if (source !== self) break;
        if (!taken) { say('nobody_there'); continue; }
        stream.close();
        let answer;
        [stream, answer] = taken;
        seen = true;
        say(null);
        space.clear();
        showPose({ ...shown, ...answer, face: answer.detected_face ? answer.face_semantic : null, contacts: answer.foot_contacts });
        continue;
      }
      if (before !== null && (at <= before || at - before > 1)) {  // another place of the video
        stream.close();
        stream = new Stream();
        before = null;
        seen = false;
        space.clear();
      }
      const { picture, part } = grab();
      if (!shown) loading = setTimeout(() => source === self && say('loading'), 700);
      const answer = await stream.ask(picture, before === null ? 1 / 30 : at - before, part);
      clearTimeout(loading);
      if (source !== self) break;
      before = at;
      shown = { picture, aspect: picture.width / picture.height };
      const person = answer.detected_person;
      if (person && answer.new_person && seen) space.clear();
      showPose({ ...shown, joints2d: answer.joints2d, joints3d: answer.joints3d, face: answer.detected_face ? answer.face_semantic : null, contacts: answer.foot_contacts });
      showSpeed(performance.now() - started, answer.analyze_ms);
      if (person) {
        if (!self.analyzed) say(null);
      } else say(seen ? 'lost' : 'nobody');
      seen ||= person;
      if (self.kind === 'file') showClock(video.currentTime, video.duration);
    }
  } catch (error) {
    if (source === self) {
      if (self.kind === 'camera') setSource(null);  // turns the camera off
      else video.pause();
      const mine = asked;
      await checkService();
      if (asked === mine) say(service.state === 'ready' ? 'stream_failed' : `need_${service.state}`, { reason: error.message, command: COMMAND, log: service.log });
    }
  } finally {
    clearTimeout(loading);
    stream.close();
  }
}

// ---- sources

function setSource(next) {
  asked++;
  source?.stop();
  source = next;
  say(null);
  clear();
  if (next) next.start();
  refreshControls();
}

function openFile(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  if (!EXTENSIONS.includes(extension)) return say('wrong_type', { types: EXTENSIONS.join(', ') });
  const url = URL.createObjectURL(file);
  const self = {
    kind: 'file', file, extension, playable: true,
    paused: () => video.paused,
    start() {
      video.srcObject = null;
      video.src = url;
      video.onerror = () => { self.playable = false; say('cannot_play'); refreshControls(); };
      video.onplay = video.onpause = refreshControls;
      video.play().catch(() => {});  // onerror has said why
      follow(self);
    },
    stop() {
      video.onerror = video.onplay = video.onpause = null;
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      if (self.result) URL.revokeObjectURL(self.result);
      self.wake?.();
    },
  };
  setSource(self);
}

async function openCamera() {
  let camera;
  setSource(null);
  const mine = asked;
  say('asking_camera');
  try {
    camera = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
  } catch (error) {
    return asked === mine && say({ NotAllowedError: 'camera_denied', NotFoundError: 'camera_missing', NotReadableError: 'camera_busy' }[error.name] ?? 'camera_failed', { reason: error.message });
  }
  if (asked !== mine) return camera.getTracks().forEach(track => track.stop());  // something else was opened meanwhile
  const self = {
    kind: 'camera',
    paused: () => false,
    start() {
      video.srcObject = camera;
      video.play();
      camera.getVideoTracks()[0].onended = () => say('camera_gone');
      follow(self);
    },
    stop() {
      camera.getTracks().forEach(track => track.stop());
      video.srcObject = null;
      self.wake?.();
    },
  };
  setSource(self);
}

let recorded = null;
async function openExample() {
  recorded ??= Promise.all([
    fetch('example.json').then(answer => answer.json()),
    // As a blob: the browser does not seek in a video from a server without range requests, demo.py's among them.
    fetch('example.webm').then(answer => answer.blob()).then(blob => URL.createObjectURL(blob)),
  ]);
  recorded.catch(() => { recorded = null; });
  const mine = ++asked, [{ fps, aspect, frames }, picture] = await recorded;
  if (asked !== mine) return;
  const split = (list, scale, size) => Array.from({ length: list.length / size }, (_, i) => list.slice(i * size, i * size + size).map(v => v / scale));
  const self = {
    kind: 'example',
    paused: () => video.paused,
    start() {
      video.srcObject = null;
      video.src = picture;
      video.loop = true;
      video.onplay = video.onpause = refreshControls;
      video.play().catch(() => {});  // a browser that starts nothing by itself leaves the button to the user
      atNextPicture(show);
    },
    stop() {
      video.onplay = video.onpause = null;
      video.loop = false;
      video.pause();
    },
  };
  let before = 0;
  function show(now, { mediaTime }) {
    if (source !== self) return;
    atNextPicture(show);
    if (mediaTime < before) space.clear();
    before = mediaTime;
    const [body, flat, face, contacts, latency, model] = frames[Math.min(frames.length - 1, Math.round(mediaTime * fps))];
    showPose({
      picture: video, aspect, joints3d: split(body, 1000, 3), joints2d: split(flat, 1000, 2),
      face: face && Object.fromEntries(['gaze_x', 'gaze_y', ...FACE].map((name, i) => [name, face[i] / 100])), contacts,
    });
    $('latency').textContent = `${latency} ms`;
    $('model-time').textContent = `${model} ms`;
    $('rate').textContent = t('per_second', { n: fps });
    showClock(mediaTime, frames.length / fps);
  }
  setSource(self);
}

async function analyze() {
  const self = source, started = performance.now(), seconds = () => ((performance.now() - started) / 1000).toFixed(0);
  if (self.file.size > MAX_BYTES) return say('too_large');
  let done, timer;
  self.analyzing = new Promise(resolve => { done = resolve; });
  refreshControls();
  try {
    if (!await serviceReady() || source !== self) return;
    video.pause();
    self.analyzed = true;
    say('analyzing', { seconds: 0 });
    timer = setInterval(() => source === self && say('analyzing', { seconds: seconds() }), 1000);
    const answer = await fetch(`api/analyze?max_seconds=${MAX_SECONDS}&ext=${self.extension}`, { method: 'POST', body: self.file });
    clearInterval(timer);
    if (source !== self) return;
    if (!answer.ok) {
      const reason = (await answer.json()).error;
      return say({ unreadable_video: 'unreadable', video_too_short: 'too_short', no_person: 'nobody_in_video', timeout: 'too_slow' }[reason] ?? 'analyze_failed', { reason });
    }
    if (self.result) URL.revokeObjectURL(self.result);
    self.result = URL.createObjectURL(await answer.blob());
    Object.assign($('download'), { href: self.result, download: self.file.name.replace(/\.\w+$/, '') + '.npz' });
    say(video.duration > MAX_SECONDS ? 'analyzed_part' : 'analyzed', { seconds: seconds() });
  } catch {
    if (source === self) say('need_offline');
  } finally {
    clearInterval(timer);
    self.analyzing = null;
    done();
    refreshControls();
  }
}

// ---- controls

$('language').onclick = () => setLanguage(language === 'zh' ? 'en' : 'zh');
$('pick-file').onclick = async () => { if (service.state === 'ready' || await serviceReady()) $('file').click(); };
$('file').onchange = ({ target }) => { if (target.files[0]) openFile(target.files[0]); target.value = ''; };
$('camera').onclick = async () => { if (await serviceReady()) openCamera(); };
$('example').onclick = openExample;
$('front').onclick = () => space.front();
$('analyze').onclick = analyze;
$('play').onclick = () => {
  if (source.analyzed) { source.analyzed = false; say(null); }
  if (video.paused) video.play(); else video.pause();
};
$('seek').oninput = ({ target }) => {
  video.currentTime = Number(target.value) * video.duration;
};
$('picture').onclick = event => {
  if (!source?.wake || source.analyzing) return;  // only a live stream can change whom it follows
  const box = $('picture').getBoundingClientRect(), [x, y, w, h] = placed($('picture'), video.videoWidth / (video.videoHeight - 1));
  const click = { x: (event.clientX - box.left - x) / w, y: (event.clientY - box.top - y) / h };
  if (click.x < 0 || click.x > 1 || click.y < 0 || click.y > 1) return;
  source.click = click;
  source.wake();
};
for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
  document.addEventListener(type, event => {
    event.preventDefault();
    $('drop').classList.toggle('over', type === 'dragenter' || type === 'dragover');
  });
}
document.addEventListener('drop', async event => {
  const file = event.dataTransfer.files[0];
  if (file && await serviceReady()) openFile(file);
});
addEventListener('resize', () => { if (posed) showPose(posed); else space.draw(); });

setLanguage(language);
checkService();
setInterval(checkService, 5000);
openExample();
