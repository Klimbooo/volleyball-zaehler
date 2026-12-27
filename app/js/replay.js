// Laufender Video-Puffer für die VAR-Funktion.
// Zwei Aufnahmen laufen zeitversetzt (je SEG s lang, um SEG/2 versetzt) und starten immer wieder neu.
// So gibt es jederzeit eine Aufnahme, die vor mindestens SEG/2 s begonnen hat -> enthält die letzten Sekunden.
// Jede Aufnahme ist eine eigenständige Videodatei (Hardware-Kodierung des Handys, volle Auflösung).

const SEG = 16;

function pickMime() {
  const c = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
  return c.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";
}

class Slot {
  constructor(stream, mime, bitrate) { this.stream = stream; this.mime = mime; this.bitrate = bitrate; this.rec = null; }
  start() {
    // Jede Aufnahme bekommt ihre eigene Teile-Liste (sonst landen Reste der alten in der neuen Datei)
    const chunks = []; this.chunks = chunks; this.started = performance.now() / 1000;
    this.rec = new MediaRecorder(this.stream, { mimeType: this.mime || undefined, videoBitsPerSecond: this.bitrate });
    this.rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    this.rec.start(1000);
  }
  age() { return performance.now() / 1000 - this.started; }
  // aktuelle Aufnahme beenden und als Datei liefern, danach sofort neu starten
  cut() {
    return new Promise(resolve => {
      const rec = this.rec, chunks = this.chunks, dur = this.age();
      const type = rec.mimeType || this.mime;
      rec.onstop = () => resolve({ blob: new Blob(chunks, { type }), duration: dur, mime: type });
      rec.stop();
      this.start();
    });
  }
  stop() { try { this.rec && this.rec.stop(); } catch { /* egal */ } }
}

export class ReplayBuffer {
  constructor(stream, { bitrate = 2_500_000 } = {}) {
    this.mime = pickMime();
    this.ok = !!window.MediaRecorder && !!stream;
    if (!this.ok) return;
    this.slots = [new Slot(stream, this.mime, bitrate), new Slot(stream, this.mime, bitrate)];
    this.slots[0].start();
    this.t2 = setTimeout(() => this.slots[1].start(), (SEG / 2) * 1000);
    // Aufnahmen regelmäßig erneuern, damit der Speicher nicht wächst
    this.timer = setInterval(() => {
      for (const s of this.slots) if (s.rec && s.age() > SEG && !this.busy) s.cut();
    }, 500);
  }
  // Clip, der mindestens `seconds` zurückreicht (sofern die App schon so lange läuft)
  async clip(seconds = 7) {
    if (!this.ok) throw new Error("Aufnahme wird auf diesem Gerät nicht unterstützt");
    this.busy = true;
    try {
      const running = this.slots.filter(s => s.rec);
      const enough = running.filter(s => s.age() >= seconds).sort((a, b) => a.age() - b.age());
      const slot = enough[0] || running.sort((a, b) => b.age() - a.age())[0];
      return await slot.cut();
    } finally { this.busy = false; }
  }
  stop() { clearInterval(this.timer); clearTimeout(this.t2); this.slots && this.slots.forEach(s => s.stop()); }
}
