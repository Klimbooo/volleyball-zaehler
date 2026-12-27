// Aufschlag-Erkennung (entspricht der Python-Auswertung "v5"):
//  1. Ruhephase auf dem Feld (Bewegung unter Schwelle "lo") von mind. calmMin Sekunden,
//     während die nahe Mannschaft vollständig auf ihrer Hälfte steht.
//  2. Danach steigt die Bewegung innerhalb von riseWithin s über "hi" und bleibt confirmFor s hoch
//     -> Ballwechsel hat begonnen = Aufschlag.
//  3. Seite: stand in der Ruhephase genau eine (nicht dauerhaft dort stehende) Person hinter der
//     nahen Grundlinie -> "N" (nah), sonst "F" (fern).
// Alle Schwellwerte kommen aus params.json und können nach dem Training ausgetauscht werden.

export class Engine {
  constructor(params, court, onServe) {
    this.p = params; this.court = court; this.onServe = onServe;
    this.det = [];      // {t, n, s, cands:[[x,y]]}
    this.mot = [];      // {t, e, es}
    this.state = "idle"; this.calmStart = null; this.calmEnd = null; this.riseT = null;
    this.lo = null; this.hi = null; this.lastPct = -1e9;
    this.status = "warte";
  }

  // --- Personen ---
  onDetections(t, boxes) {
    const p = this.p, cands = [];
    let n = 0;
    for (const [x1, y1, x2, y2, cf] of boxes) {
      const fy = Math.min(y2, 0.999), fx = (x1 + x2) / 2;
      const [wx, wy] = this.court.toWorld(fx, fy);
      if (cf >= p.countConf && y2 < 0.995 && wx > -0.7 && wx < 9.7 && wy > -0.2 && wy < 9) n++;
      if (cf >= p.zoneConf && wx > p.zoneX[0] && wx < p.zoneX[1] && wy > p.nearZoneY[0] && wy < p.nearZoneY[1]) cands.push([wx, wy]);
    }
    // statische Personen (Zuschauer, Schiedsrichter) aussortieren: standen in den letzten
    // staticWin s in mehr als staticFrac der Bilder an derselben Stelle
    const win = this.det.filter(d => d.t >= t - p.staticWin);
    const r2 = p.staticRadius ** 2;
    const moving = cands.filter(c => {
      if (win.length < 10) return true;
      const hits = win.filter(d => d.cands.some(q => (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 < r2)).length;
      return hits < p.staticFrac * win.length;
    });
    this.det.push({ t, n, s: moving.length === 1, cands });
    while (this.det.length && this.det[0].t < t - 120) this.det.shift();
    return { n, server: moving.length === 1, cands, moving };
  }

  // --- Bewegung ---
  onMotion(t, e) {
    const p = this.p;
    this.mot.push({ t, e, es: e });
    while (this.mot.length && this.mot[0].t < t - p.pctWindow) this.mot.shift();
    // Glättung über die letzten 5 Werte (≈0,5 s)
    const last = this.mot.slice(-5);
    const es = last.reduce((a, m) => a + m.e, 0) / last.length;
    this.mot[this.mot.length - 1].es = es;
    // adaptive Schwellen aus der Verteilung der letzten Minuten
    if (t - this.lastPct > 2 && this.mot.length > 100) {
      const v = this.mot.map(m => m.es).sort((a, b) => a - b);
      this.lo = v[Math.floor(p.loPct * (v.length - 1))];
      this.hi = v[Math.floor(p.hiPct * (v.length - 1))];
      this.lastPct = t;
    }
    if (this.lo === null) { this.status = "lerne Bewegung …"; return es; }
    this.step(t, es);
    return es;
  }

  step(t, es) {
    const p = this.p;
    if (this.state === "idle") {
      if (es < this.lo) { if (this.calmStart === null) this.calmStart = t; }
      else {
        if (this.calmStart !== null && t - this.calmStart >= p.calmMin) {
          this.calmEnd = t; this.state = "waitRise";
        } else this.calmStart = null;
      }
      this.status = this.calmStart !== null ? "Ruhe" : "Bewegung";
    }
    if (this.state === "waitRise") {
      if (es >= this.hi) { this.riseT = t; this.state = "confirm"; }
      else if (t - this.calmEnd > p.riseWithin) this.reset();
      this.status = "Ruhe vorbei";
    }
    if (this.state === "confirm") {
      this.status = "Ballwechsel?";
      if (t - this.riseT >= p.confirmFor) {
        const seg = this.mot.filter(m => m.t >= this.riseT && m.t <= t);
        const active = seg.filter(m => m.es > this.lo).length / Math.max(1, seg.length);
        if (active > p.confirmFrac) this.fire();
        this.reset();
      }
    }
  }

  fire() {
    const p = this.p;
    const calm = this.det.filter(d => d.t >= this.calmStart && d.t <= this.calmEnd);
    const ns = calm.map(d => d.n).sort((a, b) => a - b);
    const medN = ns.length ? ns[Math.floor(ns.length / 2)] : 0;
    if (medN < p.readyMinNear) return; // Auszeit/Pause: nahe Mannschaft nicht vollständig auf dem Feld
    const sFrames = this.det.filter(d => d.t >= this.calmStart && d.t <= this.riseT + 0.5 && d.s).length;
    const side = sFrames >= p.nearServerFrames ? "N" : "F";
    this.onServe({ t: this.riseT, side, sFrames, medN, calm: +(this.calmEnd - this.calmStart).toFixed(1) });
  }

  reset() { this.state = "idle"; this.calmStart = null; this.calmEnd = null; this.riseT = null; }
}
