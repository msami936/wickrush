import { zoneAt, shirtColour } from '/shared/aim.js';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

/** Finds people in the camera picture, entirely on this device. */
export class Vision {
  constructor(video) {
    this.video = video; this.poses = []; this.at = 0; this.last = -1; this.stream = null; this.model = null;
    this.pixels = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    this.pixels.canvas.width = this.pixels.canvas.height = 8;
  }

  async camera() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('The camera needs the https address.');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  load() {
    this.loading ??= (async () => {
      const { FilesetResolver, PoseLandmarker } = await import('/vendor/vision_bundle.mjs');
      const files = await FilesetResolver.forVisionTasks('/vendor/wasm');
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
    this.poses = this.model.detectForVideo(v, now).landmarks;
    this.at = now;
  }

  target(now, reach) {
    if (now - this.at > 300) return null;
    const { videoWidth: w, videoHeight: h } = this.video;
    let best = null;
    for (const pose of this.poses) {
      const hit = zoneAt(pose, w, h, reach);
      if (hit && (!best || hit.scale > best.scale)) best = { ...hit, pose }; // nearest person blocks those behind
    }
    return best && { zone: best.zone, colour: this.shirt(best.pose, w, h) };
  }

  shirt(pose, w, h) {
    const mean = (k) => [11, 12, 23, 24].reduce((n, i) => n + pose[i][k], 0) / 4;
    const size = Math.max(8, Math.abs(pose[11].x - pose[12].x) * w * 0.4);
    this.pixels.drawImage(this.video, mean('x') * w - size / 2, mean('y') * h - size / 2, size, size, 0, 0, 8, 8);
    const d = this.pixels.getImageData(0, 0, 8, 8).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    return shirtColour(...sum.map((n) => n / 64));
  }

  stop() { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.video.srcObject = null; this.poses = []; }
}
