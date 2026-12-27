// Spielstand nach Volleyball-Regeln (Rally-Point).
// Aufschlag von Seite X  =>  die Mannschaft auf Seite X hat den vorigen Ballwechsel gewonnen.
// Satz bis 25 (Entscheidungssatz bis 15), 2 Punkte Vorsprung. Seitenwechsel nach jedem Satz
// und im Entscheidungssatz bei 8 Punkten.

export function newMatch({ teamA, teamB, nearTeam = "A", bestOf = 3, mode = "auto" }) {
  return {
    teams: { A: teamA || "Team A", B: teamB || "Team B" },
    bestOf, nearTeam, mode,
    sets: [],                 // abgeschlossene Sätze [{A, B}]
    cur: { A: 0, B: 0 },
    serving: null,            // Team mit Aufschlag
    swappedInDecider: false,
    finished: false,
    history: [],              // für Rückgängig
    log: [],                  // Ereignisse (für Training/Analyse)
  };
}

const other = t => (t === "A" ? "B" : "A");
export const setsWon = (m, team) => m.sets.filter(s => s[team] > s[other(team)]).length;
const isDecider = m => m.sets.length === m.bestOf - 1;
const target = m => (isDecider(m) ? 15 : 25);

function snapshot(m) {
  const { history, log, ...rest } = m;
  return JSON.parse(JSON.stringify(rest));
}

export function serveFromSide(m, side, info = {}) {
  if (m.finished) return null;
  const team = side === "N" ? m.nearTeam : other(m.nearTeam);
  m.history.push(snapshot(m));
  let point = null;
  if (m.serving === null) {
    m.serving = team; // erster Aufschlag des Satzes: noch kein Punkt
  } else {
    point = team; addPoint(m, team);
  }
  m.log.push({ ...info, side, team, point, score: `${m.cur.A}:${m.cur.B}`, set: m.sets.length + 1 });
  return point;
}

export function addPoint(m, team) {
  m.cur[team]++; m.serving = team;
  const a = m.cur.A, b = m.cur.B, tg = target(m);
  if (isDecider(m) && !m.swappedInDecider && Math.max(a, b) === 8) { m.nearTeam = other(m.nearTeam); m.swappedInDecider = true; }
  if ((a >= tg || b >= tg) && Math.abs(a - b) >= 2) {
    m.sets.push({ A: a, B: b });
    m.cur = { A: 0, B: 0 }; m.serving = null;
    m.nearTeam = other(m.nearTeam); // Seitenwechsel
    const need = Math.ceil(m.bestOf / 2);
    if (setsWon(m, "A") >= need || setsWon(m, "B") >= need) m.finished = true;
  }
}

// manuelle Korrekturen
// extra.t = Zeit im Kamerabild (s) – wichtig, um eingetippte Punkte später den Erkennungsdaten zuzuordnen
export function manual(m, action, team, extra = {}) {
  m.history.push(snapshot(m));
  const nearBefore = m.nearTeam, setBefore = m.sets.length + 1;
  if (action === "plus") addPoint(m, team);
  if (action === "minus" && m.cur[team] > 0) m.cur[team]--;
  if (action === "swap") m.nearTeam = other(m.nearTeam);
  m.log.push({ manual: action, team, side: team ? (team === nearBefore ? "N" : "F") : undefined,
    score: `${m.cur.A}:${m.cur.B}`, set: setBefore, wall: Date.now(), ...extra });
}

export function undo(m, extra = {}) {
  const prev = m.history.pop();
  if (prev) Object.assign(m, prev);
  m.log.push({ manual: "undo", wall: Date.now(), ...extra });
}

export function publicState(m) {
  return {
    teams: m.teams, cur: m.cur, sets: m.sets, serving: m.serving, nearTeam: m.nearTeam, mode: m.mode,
    setsWon: { A: setsWon(m, "A"), B: setsWon(m, "B") }, finished: m.finished, ts: Date.now(),
  };
}
