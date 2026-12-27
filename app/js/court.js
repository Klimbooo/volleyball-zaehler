// Spielfeld-Kalibrierung: Homographie zwischen Bildpunkten (Pixel) und Spielfeld (Meter).
// Welt: x = 0..9 über die Breite, y = 0 an der nahen Grundlinie, 9 am Netz, 18 an der fernen Grundlinie.

export const WORLD_CORNERS = [[0, 0], [9, 0], [9, 18], [0, 18]]; // nah-links, nah-rechts, fern-rechts, fern-links

function solve(A, b) { // Gauß-Elimination, A n×n
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function apply(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export class Court {
  // imgPts: 4 Bildpunkte in normierten Koordinaten (0..1), Reihenfolge wie WORLD_CORNERS
  constructor(imgPts) {
    this.imgPts = imgPts;
    this.toWorldH = homography(imgPts, WORLD_CORNERS);
    this.toImgH = homography(WORLD_CORNERS, imgPts);
  }
  toWorld(nx, ny) { return apply(this.toWorldH, nx, ny); }
  toImg(wx, wy) { return apply(this.toImgH, wx, wy); }
}
