import { Court } from "./court.js";
import { Detector } from "./detector.js";
import { Motion } from "./motion.js";
import { Engine } from "./engine.js";
import { newMatch, serveFromSide, manual, undo, publicState, setsWon } from "./score.js";
import { Sync, randomCode } from "./sync.js";
import { ReplayBuffer } from "./replay.js";
import { newKey, importKey, seal } from "./crypto.js";

const $ = id => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const video = $("video"), overlay = $("overlay"), octx = overlay.getContext("2d");

let params, detector, motion, engine, court, match, sync, code, replay, varKey, varKeyText;
let calibPts = [], mode = "setup", sourceKind = "camera", t0 = 0;
let lastDet = -1e9, lastMot = -1e9, detBusy = false, lastBoxes = [], lastInfo = null, lastEs = 0;
let detTimes = [];
const events = [];
// Datenprotokoll für das Training: Bewegung [t, Energie] und Personen [t, nahe Spieler, Aufschläger vorne 0/1, Kandidaten]
const rec = { motion: [], det: [] };
window.__vb = { events, rec, get match() { return match; }, get engine() { return engine; } };

// ---------- Hilfen ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* privat/voll */ } },
};
const now = () => (sourceKind === "camera" ? performance.now() / 1000 - t0 : video.currentTime);
const choice = name => document.querySelector(`input[name="${name}"]:checked`).value;
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

// Bildschirm anlassen; die Sperre geht verloren, wenn die Seite kurz verdeckt war -> neu anfordern
async function wakeLock() {
  try { if ("wakeLock" in navigator && document.visibilityState === "visible") await navigator.wakeLock.request("screen"); } catch { /* egal */ }
}
document.addEventListener("visibilitychange", () => { if (mode === "run") wakeLock(); });

// Lebenszeichen an die Anzeige-Geräte (alle 10 s)
setInterval(() => { if (sync && match) sync.publishState({ ...publicState(match), heartbeat: true }); }, 10000);

// ---------- Start ----------
async function init() {
  params = await (await fetch("params.json", { cache: "no-store" })).json();
  $("teamA").value = store.get("teamA", "Heim"); $("teamB").value = store.get("teamB", "Gast");
  document.querySelectorAll('input[name="source"]').forEach(el => (el.onchange = () => { if (choice("source") === "file") $("fileInput").click(); }));
  $("fileInput").onchange = () => { const f = $("fileInput").files[0]; $("fileLabel").textContent = f ? f.name : "Testvideo"; };
  $("setup").addEventListener("input", renderSetup); renderSetup();
  $("btnStart").onclick = start;
  if (qs.get("auto")) start();
}

// Teamnamen in Auswahl und Feld-Skizze übernehmen, nahe Hälfte in der Farbe des gewählten Teams
function renderSetup() {
  const names = { A: $("teamA").value.trim() || "Team A", B: $("teamB").value.trim() || "Team B" };
  const near = choice("nearTeam"), far = near === "A" ? "B" : "A";
  const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  $("nearA").textContent = names.A; $("nearB").textContent = names.B;
  $("picNear").textContent = short(names[near], 16); $("picFar").textContent = short(names[far], 11);
  $("courtPic").dataset.near = near;
}

async function start() {
  $("btnStart").disabled = true;
  const st = $("loadStatus");
  st.textContent = "Lade Erkennungsmodell …";
  try {
    detector = new Detector();
    const be = await detector.load("models/yolo11n.onnx");
    st.textContent = `Modell geladen (${be}). Starte Video …`;
  } catch (e) {
    st.textContent = "Modell konnte nicht geladen werden: " + e.message; $("btnStart").disabled = false; return;
  }
  store.set("teamA", $("teamA").value); store.set("teamB", $("teamB").value);
  try {
    if (qs.get("video")) {
      sourceKind = "file"; video.src = qs.get("video");
    } else if (choice("source") === "file") {
      const f = $("fileInput").files[0];
      if (!f) { st.textContent = "Bitte zuerst ein Testvideo auswählen."; $("btnStart").disabled = false; $("fileInput").click(); return; }
      sourceKind = "file"; video.src = URL.createObjectURL(f);
    } else {
      sourceKind = "camera";
      video.srcObject = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
    }
    await new Promise(r => (video.readyState >= 1 ? r() : video.addEventListener("loadedmetadata", r, { once: true })));
    if (qs.get("t")) video.currentTime = +qs.get("t");
    if (sourceKind === "file") { try { await video.play(); } catch { /* Hintergrund-Tab: egal */ } video.pause(); }
    else await video.play();
  } catch (e) {
    st.textContent = "Kamera/Video konnte nicht gestartet werden: " + e.message; $("btnStart").disabled = false; return;
  }
  $("setup").hidden = true; $("main").hidden = false;
  resizeOverlay(); new ResizeObserver(resizeOverlay).observe($("stage"));
  motion = new Motion();
  const saved = qs.get("calib") ? qs.get("calib").split(",").map(Number) : store.get("calib", null);
  if (saved && saved.length === 8) calibPts = [0, 2, 4, 6].map(i => [saved[i], saved[i + 1]]);
  if (qs.get("auto") && calibPts.length === 4) finishCalib(); else startCalib();
  requestFrame();
}

function resizeOverlay() {
  const r = $("stage").getBoundingClientRect();
  overlay.width = Math.round(r.width * devicePixelRatio); overlay.height = Math.round(r.height * devicePixelRatio);
  draw();
}

// ---------- Kalibrierung ----------
const CALIB_TEXT = ["1/4: Ecke NAH LINKS antippen", "2/4: Ecke NAH RECHTS antippen", "3/4: Ecke FERN RECHTS antippen", "4/4: Ecke FERN LINKS antippen"];
function startCalib() {
  mode = "calib"; $("main").classList.remove("running"); $("game").hidden = true; $("calibBar").hidden = false; $("calibHint").hidden = false;
  if (sourceKind === "file") video.pause();
  updateCalibUI();
}
function updateCalibUI() {
  $("calibText").textContent = calibPts.length < 4 ? CALIB_TEXT[calibPts.length] : "Passt das rote Feld auf die Linien? Dann „fertig“.";
  document.querySelectorAll("#calibPic circle").forEach((c, i) => c.setAttribute("class", i < calibPts.length ? "done" : i === calibPts.length ? "next" : ""));
  $("btnCalibDone").disabled = calibPts.length !== 4;
  draw(); // auch bei angehaltenem Testvideo sofort zeigen
}
overlay.addEventListener("pointerdown", e => {
  if (mode !== "calib") return;
  const r = overlay.getBoundingClientRect();
  const p = [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  if (calibPts.length >= 4) calibPts = [];
  calibPts.push(p); updateCalibUI();
});
$("btnCalibReset").onclick = () => { calibPts = []; updateCalibUI(); };
$("btnCalibDone").onclick = finishCalib;
$("btnRecalib").onclick = startCalib;

async function finishCalib() {
  court = new Court(calibPts);
  store.set("calib", calibPts.flat());
  motion.setCourt(court);
  $("calibBar").hidden = true; $("calibHint").hidden = true; $("game").hidden = false; $("main").classList.add("running");
  if (!match) await startMatch();
  engine = new Engine(params, court, onServe);
  mode = "run"; wakeLock();
  if (sourceKind === "file") { video.playbackRate = +(qs.get("rate") || 1); await video.play().catch(() => {}); }
  t0 = performance.now() / 1000;
  startReplay();
}

// ---------- VAR: laufender Puffer der letzten Sekunden ----------
function startReplay() {
  if (replay) return;
  try {
    const stream = sourceKind === "camera" ? video.srcObject : (video.captureStream ? video.captureStream() : null);
    replay = new ReplayBuffer(stream);
  } catch (e) { console.warn("VAR nicht verfügbar", e); replay = null; }
}

const VAR_CHUNK = 48 * 1024;
async function handleVar(id, seconds) {
  const send = (header, data) => seal(varKey, { id, ...header }, data).then(b => sync.publishVar(b));
  try {
    if (!replay || !replay.ok) throw new Error("Aufnahme auf diesem Kamera-Handy nicht möglich");
    await send({ type: "status", text: "Clip wird erstellt …" });
    const clip = await replay.clip(seconds);
    const bytes = new Uint8Array(await clip.blob.arrayBuffer());
    const n = Math.ceil(bytes.length / VAR_CHUNK);
    for (let i = 0; i < n; i++) {
      await send({ type: "chunk", i, n, mime: clip.mime, duration: clip.duration, want: seconds, size: bytes.length },
        bytes.subarray(i * VAR_CHUNK, (i + 1) * VAR_CHUNK));
    }
    match.log.push({ var: id, t: +now().toFixed(2), bytes: bytes.length, wall: Date.now() });
    const li = document.createElement("li"); li.textContent = `${fmt(now())} – VAR-Clip gesendet (${(bytes.length / 1e6).toFixed(1)} MB)`;
    $("events").prepend(li);
  } catch (e) {
    send({ type: "error", text: e.message || String(e) }).catch(() => {});
  }
}

// ---------- Spiel ----------
async function startMatch() {
  const resume = store.get("match", null);
  code = qs.get("code") || (resume && !resume.finished && Date.now() - resume.saved < 6 * 3600e3 && !qs.get("video") ? resume.code : randomCode());
  // Schlüssel für die VAR-Clips: bleibt pro Spiel gleich (steht im QR-Code)
  if (resume && resume.code === code && resume.key) { varKeyText = resume.key; varKey = await importKey(varKeyText); }
  else { const k = await newKey(); varKey = k.key; varKeyText = k.text; }
  if (resume && resume.code === code && !qs.get("video")) { match = resume.match; }
  else match = newMatch({ teamA: $("teamA").value, teamB: $("teamB").value, nearTeam: choice("nearTeam"), bestOf: +choice("bestOf"),
    mode: qs.get("mode") || choice("mode") });
  sync = new Sync(code, { onCommand: onRemoteCommand, onStatus: s => { $("netStatus").textContent = s; $("netStatus").classList.toggle("on", s === "verbunden"); } });
  sync.connect();
  const url = new URL("viewer.html", location.href); url.search = ""; url.searchParams.set("code", code); url.hash = "k=" + varKeyText;
  $("viewerLink").href = url.href; $("viewerLink").textContent = url.href; $("codeLabel").textContent = code;
  try { $("qr").innerHTML = ""; new QRCode($("qr"), { text: url.href, width: 256, height: 256 }); } catch { /* ohne QR */ }
  changed(); // Anfangsstand sofort an Anzeige-Geräte senden
}

function onServe(ev) {
  const info = { t: +ev.t.toFixed(2), sFrames: ev.sFrames, medN: ev.medN, calm: ev.calm };
  const li = document.createElement("li");
  if (match.mode === "manual") {
    // Manueller Modus: Erkennung nur protokollieren (zum späteren Vergleich), Punkte kommen vom Anzeige-Handy
    match.log.push({ ...info, side: ev.side, suggestion: true, set: match.sets.length + 1 });
    events.push({ ...ev, point: null, suggestion: true });
    li.innerHTML = `<span class="${ev.side}">${ev.side === "N" ? "nah" : "fern"}</span> ${fmt(ev.t)} – erkannt (nur protokolliert)`;
    $("events").prepend(li);
    return;
  }
  const point = serveFromSide(match, ev.side, info);
  events.push({ ...ev, point });
  li.innerHTML = `<span class="${ev.side}">${ev.side === "N" ? "nah" : "fern"}</span> ${fmt(ev.t)} – ${point ? "Punkt " + match.teams[point] : "erster Aufschlag"} (${match.cur.A}:${match.cur.B})`;
  $("events").prepend(li);
  changed();
}

const seenCmds = new Set();
function onRemoteCommand(c) {
  if (!c || !c.cmd || !match) return;
  if (c.ts) { const id = `${c.ts}-${c.cmd}-${c.team}`; if (seenCmds.has(id)) return; seenCmds.add(id); } // doppelte Zustellung ignorieren
  const extra = { t: +now().toFixed(2), from: c.from || "kamera" };
  if (c.cmd === "var") { if (c.id) handleVar(String(c.id).slice(0, 20), Math.min(15, Math.max(3, +c.seconds || 7))); return; }
  if (c.cmd === "undo") undo(match, extra);
  else if (["plus", "minus", "swap"].includes(c.cmd) && (c.cmd === "swap" || c.team === "A" || c.team === "B")) manual(match, c.cmd, c.team, extra);
  else return;
  if (c.cmd === "plus") {
    const li = document.createElement("li");
    li.textContent = `${fmt(extra.t)} – Punkt ${match.teams[c.team]} eingetippt (${match.cur.A}:${match.cur.B})`;
    $("events").prepend(li);
  }
  changed();
}
document.querySelectorAll("[data-cmd]").forEach(b => (b.onclick = () => onRemoteCommand({ cmd: b.dataset.cmd, team: b.dataset.team })));

function changed() {
  renderScore();
  sync && sync.publishState(publicState(match));
  if (sourceKind === "camera") store.set("match", { code, key: varKeyText, match, saved: Date.now(), finished: match.finished });
}

function renderScore() {
  for (const t of ["A", "B"]) {
    const el = $("t" + t);
    el.querySelector(".name").textContent = match.teams[t];
    el.querySelector(".pts").textContent = match.cur[t];
    el.querySelector(".sets").textContent = `Sätze ${setsWon(match, t)}` + (match.sets.length ? " (" + match.sets.map(s => `${s[t]}`).join(", ") + ")" : "");
    el.classList.toggle("serving", match.serving === t);
  }
  $("setNo").textContent = match.finished ? "Spiel beendet" : `Satz ${match.sets.length + 1}`;
  $("sideInfo").textContent = `${match.teams[match.nearTeam]} auf Kamera-Seite, ${match.mode === "manual" ? "manuell" : "automatisch"}`;
}

$("btnExport").onclick = () => {
  const data = { app: "volleyball-zaehler", format: 1, mode: match.mode, teams: match.teams, params, calib: calibPts, events,
    log: match.log, sets: match.sets, cur: match.cur, rec, exported: new Date().toISOString() };
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
  a.download = `volleyball-protokoll-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.json`;
  a.click();
};

// ---------- Verarbeitungsschleife ----------
function requestFrame() {
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(tick);
  else requestAnimationFrame(tick);
}

function tick() {
  const t = now();
  if (mode === "run" && !video.paused) {
    if (t - lastMot >= 1 / params.motionFps - 0.005) {
      lastMot = t;
      const e = motion.step(video);
      if (e !== null) { lastEs = engine.onMotion(t, e); rec.motion.push([+t.toFixed(2), e]); }
    }
    if (!detBusy && t - lastDet >= 1 / params.detectFps - 0.005) {
      lastDet = t; detBusy = true;
      const t1 = performance.now();
      detector.detect(video, video.videoWidth, video.videoHeight, 0.25).then(boxes => {
        detTimes.push(performance.now() - t1); if (detTimes.length > 20) detTimes.shift();
        lastBoxes = boxes; lastInfo = engine.onDetections(t, boxes);
        rec.det.push([+t.toFixed(2), lastInfo.n, lastInfo.server ? 1 : 0, lastInfo.cands.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)])]);
      }).catch(err => console.error(err)).finally(() => (detBusy = false));
    }
    $("engStatus").textContent = engine.status;
    const ms = detTimes.length ? detTimes.reduce((a, b) => a + b) / detTimes.length : 0;
    $("perf").textContent = `${detector.backend} · ${ms.toFixed(0)} ms/Bild · ${fmt(t)}`;
  }
  draw();
  requestFrame();
}

// ---------- Zeichnen ----------
function draw() {
  const W = overlay.width, H = overlay.height;
  octx.clearRect(0, 0, W, H);
  const P = ([x, y]) => [x * W, y * H];
  if (mode === "calib") {
    octx.fillStyle = "#ff3b30"; octx.strokeStyle = "#ff3b30"; octx.lineWidth = 3;
    const k = devicePixelRatio;
    calibPts.forEach((p, i) => { const [x, y] = P(p); octx.beginPath(); octx.arc(x, y, 7 * k, 0, 7); octx.fill(); octx.font = `bold ${18 * k}px system-ui`; octx.fillText(String(i + 1), x + 10 * k, y - 10 * k); });
    if (calibPts.length === 4) drawCourt(new Court(calibPts), P);
    return;
  }
  if (mode !== "run" || !$("chkDebug").checked) return;
  drawCourt(court, P);
  for (const [x1, y1, x2, y2] of lastBoxes) {
    const [wx, wy] = court.toWorld((x1 + x2) / 2, Math.min(y2, 0.999));
    const inNear = wx > -0.7 && wx < 9.7 && wy > -0.2 && wy < 9;
    const inZone = wy < params.nearZoneY[1] && wx > params.zoneX[0] && wx < params.zoneX[1];
    octx.strokeStyle = inZone ? "#ff9500" : inNear ? "#34c759" : "rgba(255,255,255,.35)";
    octx.lineWidth = inZone ? 4 : 2;
    octx.strokeRect(x1 * W, y1 * H, (x2 - x1) * W, (y2 - y1) * H);
  }
  // Bewegungsbalken
  if (engine && engine.hi) {
    const bw = W * 0.25, bh = 10 * devicePixelRatio, x = W - bw - 12, y = 12;
    octx.fillStyle = "rgba(0,0,0,.5)"; octx.fillRect(x, y, bw, bh);
    const scale = v => Math.min(1, v / (engine.hi * 2));
    octx.fillStyle = lastEs < engine.lo ? "#34c759" : lastEs < engine.hi ? "#ffcc00" : "#ff3b30";
    octx.fillRect(x, y, bw * scale(lastEs), bh);
    octx.fillStyle = "#fff"; octx.fillRect(x + bw * scale(engine.lo), y, 2, bh); octx.fillRect(x + bw * scale(engine.hi), y, 2, bh);
  }
  if (lastInfo && lastInfo.server) {
    octx.fillStyle = "#ff9500"; octx.font = `bold ${16 * devicePixelRatio}px system-ui`;
    octx.fillText("Aufschläger nah", 12, H - 14);
  }
}

function drawCourt(c, P) {
  const line = (a, b, col, w) => { octx.strokeStyle = col; octx.lineWidth = w; octx.beginPath(); octx.moveTo(...P(c.toImg(...a))); octx.lineTo(...P(c.toImg(...b))); octx.stroke(); };
  line([0, 0], [9, 0], "#ff3b30", 3); line([9, 0], [9, 18], "#ff3b30", 3); line([9, 18], [0, 18], "#ff3b30", 3); line([0, 18], [0, 0], "#ff3b30", 3);
  line([0, 9], [9, 9], "#ffffff", 2); line([0, 6], [9, 6], "rgba(255,255,255,.5)", 1); line([0, 12], [9, 12], "rgba(255,255,255,.5)", 1);
  line([-0.5, -0.3], [9.5, -0.3], "#ff9500", 2);
}

init();
