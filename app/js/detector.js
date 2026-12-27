// Personenerkennung im Browser: YOLO11n (ONNX) über onnxruntime-web (WebGPU, sonst WebAssembly).
/* global ort */

const SIZE = 640;

export class Detector {
  constructor() {
    this.session = null;
    this.backend = "";
    this.canvas = document.createElement("canvas");
    this.canvas.width = SIZE; this.canvas.height = SIZE;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.input = new Float32Array(3 * SIZE * SIZE);
  }

  async load(url) {
    ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
    const tries = [];
    if (navigator.gpu) tries.push("webgpu");
    tries.push("wasm");
    let lastErr;
    for (const ep of tries) {
      try {
        this.session = await ort.InferenceSession.create(url, { executionProviders: [ep], graphOptimizationLevel: "all" });
        this.backend = ep;
        return ep;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }

  // source: <video> oder <canvas>; liefert Personen in normierten Koordinaten (0..1)
  async detect(source, srcW, srcH, minConf = 0.25) {
    const scale = Math.min(SIZE / srcW, SIZE / srcH);
    const w = Math.round(srcW * scale), h = Math.round(srcH * scale);
    const ox = Math.floor((SIZE - w) / 2), oy = Math.floor((SIZE - h) / 2);
    const ctx = this.ctx;
    ctx.fillStyle = "rgb(114,114,114)"; ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(source, ox, oy, w, h);
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const n = SIZE * SIZE, inp = this.input;
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      inp[i] = px[j] / 255; inp[i + n] = px[j + 1] / 255; inp[i + 2 * n] = px[j + 2] / 255;
    }
    const tensor = new ort.Tensor("float32", inp, [1, 3, SIZE, SIZE]);
    const out = await this.session.run({ [this.session.inputNames[0]]: tensor });
    const o = out[this.session.outputNames[0]];
    const data = o.data, N = o.dims[2]; // [1, 84, N]
    const boxes = [];
    for (let k = 0; k < N; k++) {
      const s = data[4 * N + k]; // Klasse 0 = Person
      if (s < minConf) continue;
      const cx = data[k], cy = data[N + k], bw = data[2 * N + k], bh = data[3 * N + k];
      const x1 = (cx - bw / 2 - ox) / scale / srcW, y1 = (cy - bh / 2 - oy) / scale / srcH;
      const x2 = (cx + bw / 2 - ox) / scale / srcW, y2 = (cy + bh / 2 - oy) / scale / srcH;
      boxes.push([x1, y1, x2, y2, s]);
    }
    return nms(boxes, 0.5);
  }
}

function iou(a, b) {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  return inter / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter + 1e-9);
}

function nms(boxes, thr) {
  boxes.sort((a, b) => b[4] - a[4]);
  const keep = [];
  for (const b of boxes) if (keep.every(k => iou(k, b) < thr)) keep.push(b);
  return keep;
}
