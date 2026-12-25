import { zoneAt, colours, blankHalf } from '../shared/aim.js';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

function boxOf(pose) {
  const seen = pose.filter((p) => (p.visibility ?? 1) > 0.4);
  if (seen.length < 4) return null;
  const xs = seen.map((p) => p.x), ys = seen.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** Finds people in the camera picture, entirely on this device. */
export class Vision {
  constructor(video) {
    this.video = video; this.people = []; this.at = 0; this.last = -1; this.stream = null; this.model = null;
    this.pixels = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    this.pixels.canvas.width = this.pixels.canvas.height = 12;
  }

  async camera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('The camera needs the https address.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  load() {
    this.loading ??= (async () => {
      const { FilesetResolver, PoseLandmarker } = await import('../vendor/vision_bundle.mjs');
      const files = await FilesetResolver.forVisionTasks(new URL('../vendor/wasm', import.meta.url).href);
      const make = (delegate) => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 5 });
      this.model = await make('GPU').catch(() => make('CPU'));
    })().catch((e) => { this.loading = null; throw e; });
    return this.loading;
  }

  /** Call every frame; it only does work when the camera has a new picture. */
  look(now) {
    const v = this.video;
    if (!this.model || !this.stream || v.readyState < 2 || v.currentTime === this.last) return;
    this.last = v.currentTime;
    this.people = this.model.detectForVideo(v, now).landmarks.map((pose) => ({ pose, look: this.lookOf(pose), box: boxOf(pose) }));
    this.at = now;
  }

  /** The nearest person under the reticle. */
  target(now, reach) {
    if (now - this.at > 300) return null;
    const { videoWidth: w, videoHeight: h } = this.video;
    let best = null;
    for (const person of this.people) {
      const hit = zoneAt(person.pose, w, h, reach);
      if (hit && (!best || hit.scale > best.scale)) best = { ...hit, person };
    }
    return best;
  }

  /** Clothing colours only: a patch of the top and a patch of the thighs. */
  lookOf(pose) {
    const seen = (...ids) => ids.every((i) => (pose[i].visibility ?? 1) > 0.4);
    const mid = (a, b, k) => (pose[a][k] + pose[b][k]) / 2;
    if (!seen(11, 12)) return null;
    const { videoWidth: w, videoHeight: h } = this.video;
    const wide = Math.abs(pose[11].x - pose[12].x) * w;
    const top = mid(11, 12, 'y') * h, x = mid(11, 12, 'x') * w;
    const hips = seen(23, 24) ? mid(23, 24, 'y') * h : top + wide * 1.2;
    const size = Math.max(8, Math.max(wide, Math.abs(hips - top) * 0.5) * 0.55);
    const upper = this.patch(x - size / 2, top + (hips - top) * 0.15, size, (hips - top) * 0.7);
    if (!upper) return null;
    let legs = null;
    if (seen(23, 25)) {
      const y0 = pose[23].y * h, y1 = pose[25].y * h, s = Math.max(4, size * 0.3);
      legs = this.patch(((pose[23].x + pose[25].x) / 2) * w - s / 2, y0 + (y1 - y0) * 0.3, s, (y1 - y0) * 0.6);
    }
    return [...upper, ...(legs ?? blankHalf())];
  }

  patch(x, y, w, h) {
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(this.video.videoWidth, x + w), y1 = Math.min(this.video.videoHeight, y + h);
    if (x1 - x0 < 3 || y1 - y0 < 3) return null;
    this.pixels.drawImage(this.video, x0, y0, x1 - x0, y1 - y0, 0, 0, 12, 12);
    return colours(this.pixels.getImageData(0, 0, 12, 12).data);
  }

  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video.srcObject = null; this.people = []; }
}
