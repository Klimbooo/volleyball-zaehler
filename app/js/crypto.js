// Ende-zu-Ende-Verschlüsselung für Videoclips (AES-GCM).
// Der Schlüssel entsteht auf dem Kamera-Handy und steht nur im Link hinter dem "#" –
// dieser Teil wird nie an einen Server gesendet. Ohne Link kann niemand die Clips entschlüsseln.

const b64u = {
  enc: bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)),
};

export async function newKey() {
  const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 128 }, true, ["encrypt", "decrypt"]);
  return { key: k, text: b64u.enc(new Uint8Array(await crypto.subtle.exportKey("raw", k))) };
}

export async function importKey(text) {
  return crypto.subtle.importKey("raw", b64u.dec(text), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

// Nachricht: [12 Byte IV][verschlüsselt: 4 Byte Kopflänge | Kopf (JSON) | Daten]
export async function seal(key, header, data = new Uint8Array(0)) {
  const h = new TextEncoder().encode(JSON.stringify(header));
  const plain = new Uint8Array(4 + h.length + data.length);
  new DataView(plain.buffer).setUint32(0, h.length);
  plain.set(h, 4); plain.set(data, 4 + h.length);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return out;
}

export async function open(key, msg) {
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: msg.slice(0, 12) }, key, msg.slice(12)));
  const hl = new DataView(plain.buffer).getUint32(0);
  return { header: JSON.parse(new TextDecoder().decode(plain.slice(4, 4 + hl))), data: plain.slice(4 + hl) };
}
