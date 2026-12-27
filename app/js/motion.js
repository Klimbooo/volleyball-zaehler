// Bewegungsenergie auf dem Spielfeld: Anteil veränderter Pixel zwischen zwei Bildern (0,1 s Abstand).

const W = 480, H = 270;

export class Motion {
  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = W; this.canvas.height = H;
    this.ctx = this.canvas.getContext("2d", { willReadFrequently: true });
    this.prev = null;
    this.mask = null;
  }

  // court: Court-Objekt; Maske = Spielfeld + 1 m Rand
  setCourt(court) {
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.beginPath();
    [[-1, -1], [10, -1], [10, 19], [-1, 19]].forEach(([x, y], i) => {
      const [nx, ny] = court.toImg(x, y);
      i ? g.lineTo(nx * W, ny * H) : g.moveTo(nx * W, ny * H);
    });
    g.closePath(); g.fill();
    const d = g.getImageData(0, 0, W, H).data;
    this.mask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) this.mask[i] = d[i * 4] > 127 ? 1 : 0;
    this.prev = null;
  }

  // liefert Anzahl bewegter Pixel im Spielfeld (oder null beim ersten Bild)
  step(source) {
    this.ctx.drawImage(source, 0, 0, W, H);
    const d = this.ctx.getImageData(0, 0, W, H).data;
    const g = new Uint8Array(W * H);
    for (let i = 0, j = 0; i < W * H; i++, j += 4) g[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    let e = null;
    if (this.prev && this.mask) {
      e = 0;
      const p = this.prev, m = this.mask;
      for (let i = 0; i < g.length; i++) if (m[i] && Math.abs(g[i] - p[i]) > 18) e++;
    }
    this.prev = g;
    return e;
  }
}
