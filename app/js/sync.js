// Live-Übertragung zwischen Kamera-Handy und Anzeige-Geräten über einen öffentlichen MQTT-Broker.
// Spielstand und Befehle: unverschlüsselt (nur Teamnamen/Punkte) unter einem zufälligen Spielcode.
// VAR-Clips: Ende-zu-Ende-verschlüsselt (siehe crypto.js).
/* global mqtt */

export const BROKER = "wss://broker.hivemq.com:8884/mqtt";
const topic = (code, kind) => `vbscore/v1/${code}/${kind}`;

export function randomCode() {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => a[b % a.length]).join("");
}

export class Sync {
  constructor(code, { onCommand, onState, onStatus, onVar } = {}) {
    this.code = code; this.onCommand = onCommand; this.onState = onState; this.onVar = onVar;
    this.onStatus = onStatus || (() => {});
    this.client = null; this.queue = [];
  }
  connect() {
    if (typeof mqtt === "undefined") { this.onStatus("offline"); return; }
    this.client = mqtt.connect(BROKER, { reconnectPeriod: 3000, connectTimeout: 8000, clean: true });
    this.client.on("connect", () => {
      this.onStatus("verbunden");
      if (this.onCommand) this.client.subscribe(topic(this.code, "cmd"));
      if (this.onState) this.client.subscribe(topic(this.code, "state"));
      if (this.onVar) this.client.subscribe(topic(this.code, "var"));
      if (this.pending) this.publishState(this.pending);
      const q = this.queue; this.queue = []; q.forEach(c => this.sendCommand(c));
    });
    this.client.on("reconnect", () => this.onStatus("verbinde …"));
    this.client.on("offline", () => this.onStatus("offline"));
    this.client.on("message", (tp, msg) => {
      if (tp.endsWith("/var")) { if (this.onVar) this.onVar(new Uint8Array(msg)); return; }
      let data; try { data = JSON.parse(msg.toString()); } catch { return; }
      if (tp.endsWith("/cmd") && this.onCommand) this.onCommand(data);
      if (tp.endsWith("/state") && this.onState) this.onState(data);
    });
  }
  get connected() { return !!(this.client && this.client.connected); }
  publishState(state) {
    this.pending = state;
    if (this.connected) this.client.publish(topic(this.code, "state"), JSON.stringify(state), { retain: true, qos: 1 });
  }
  sendCommand(cmd) {
    const c = { ...cmd, ts: cmd.ts || Date.now() };
    if (this.connected) this.client.publish(topic(this.code, "cmd"), JSON.stringify(c), { qos: 1 });
    else this.queue.push(c);
  }
  publishVar(bytes) {
    return new Promise((resolve, reject) => {
      if (!this.connected) return reject(new Error("keine Verbindung"));
      this.client.publish(topic(this.code, "var"), bytes, { qos: 1 }, err => (err ? reject(err) : resolve()));
    });
  }
}
