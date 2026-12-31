# Volleyball Zähler – Anleitung

Die App zählt den Spielstand automatisch. Ein Handy filmt erhöht von hinter einer Grundlinie
(z. B. Tribüne), erkennt jeden Aufschlag und vergibt den Punkt nach der Regel
**„Wer aufschlägt, hat den vorigen Ballwechsel gewonnen“**. Der Stand wird live an beliebig viele
Anzeige-Geräte übertragen.

## Ordner

| Datei / Ordner | Zweck |
|---|---|
| `app/index.html` | Kamera-App (Handy auf der Tribüne) |
| `app/viewer.html` | Live-Anzeige (Handy, Tablet, Fernseher) |
| `app/params.json` | Alle Schwellwerte der Erkennung – wird nach dem Training ausgetauscht |
| `app/models/yolo11n.onnx` | Personenerkennung (läuft direkt auf dem Handy) |
| `app/js/` | Programmcode (Kalibrierung, Erkennung, Bewegung, Aufschlag-Logik, Spielstand, Übertragung) |
| `Aufschlaege_markieren.html` | Werkzeug zum Markieren von Aufschlägen in Spielvideos |

## 1. App online stellen (einmalig)

Die Kamera funktioniert im Browser nur über **https**. Am einfachsten:

**Netlify Drop** (kostenlos, ohne Programmieren)
1. https://app.netlify.com/drop öffnen und kostenloses Konto anlegen.
2. Den Ordner `app` in das Browserfenster ziehen.
3. Netlify zeigt eine Adresse wie `https://irgendwas.netlify.app` – das ist die App.

Alternativ GitHub Pages oder Cloudflare Pages – jeweils den Inhalt von `app/` hochladen.

## 2. In der Halle

1. Handy im **Querformat** erhöht hinter einer Grundlinie befestigen (Stativ/Klemme), ans Ladekabel.
   Das ganze Feld und **2–3 m hinter der nahen Grundlinie** müssen im Bild sein.
2. App öffnen → Teams eintragen, wählen welches Team **nah an der Kamera** beginnt → „Weiter“.
3. **Kalibrieren:** die 4 Feldecken antippen (nah links, nah rechts, fern rechts, fern links).
   Das rote Rechteck muss auf den Linien liegen. Die Kalibrierung wird gespeichert.
4. „Spiel starten“. Den Link bzw. QR-Code unten auf einem anderen Gerät öffnen → große Anzeige.
5. Das Handy kann jetzt liegen bleiben. Falls nötig kann man **auf dem Anzeige-Gerät korrigieren**
   (+1/−1 unter jedem Team, Rückgängig, Anzeige spiegeln).
6. Nach dem Spiel auf dem Handy „Protokoll speichern“ – das hilft beim Verbessern.

Hinweise
- Der erste Aufschlag eines Satzes gibt noch keinen Punkt; ab dem zweiten zählt jeder Aufschlag.
- Satzende (25 bzw. 15 im Entscheidungssatz, 2 Punkte Vorsprung) und Seitenwechsel erkennt die App selbst.
- Die Erkennung lernt in den ersten ~10 Sekunden die Bewegung in der Halle („lerne Bewegung …“).
- Die Live-Anzeige läuft über einen öffentlichen Übertragungsdienst (HiveMQ); übertragen werden nur
  Teamnamen und Punktestand unter dem zufälligen Spielcode.

## VAR (Videobeweis)

Auf dem Anzeige-Handy **„VAR“** antippen → das Kamera-Handy schickt die letzten Sekunden als Video
(volle Auflösung, je nach Verbindung ein paar Sekunden Ladezeit).

- Der Clip startet 7 Sekunden vor dem Antippen in ¼-Zeitlupe.
- **◀ Bild / Bild ▶**: ein Einzelbild zurück/vor – so den Moment des Aufpralls suchen.
- **Zoom 2× / 4×** (oder Doppeltipp ins Bild), mit dem Finger verschieben.
- **Foto speichern**: das aktuelle Bild in voller Auflösung speichern.
- Die Clips sind **Ende-zu-Ende verschlüsselt**; der Schlüssel steckt nur im QR-Code/Link.
  Wer die Anzeige vor diesem Update geöffnet hat, muss den QR-Code einmal neu scannen.
- Grenzen: Auf der **nahen** Hälfte gut zu erkennen, auf der fernen ist der Ball im Bild sehr klein.
  Bei 30 Bildern/s fliegt ein harter Ball zwischen zwei Bildern ca. einen halben Meter – der exakte
  Aufprall ist nicht immer auf einem Bild.

## Manueller Modus (Trainingsdaten sammeln)

Beim Einrichten bei „Wer zählt?“ **Manuell** wählen. Das Kamera-Handy filmt und erkennt wie gewohnt, vergibt aber
**keine** Punkte selbst. Stattdessen zeigt das Anzeige-Handy am Feld zwei große Knöpfe
**„Punkt Team A“ / „Punkt Team B“** und „Rückgängig“.

- Nach jedem Ballwechsel einfach das Team antippen, das den Punkt gemacht hat.
- Das Kamera-Handy protokolliert dabei seine Erkennungsdaten **und** jeden eingetippten Punkt mit Zeit.
- Nach dem Spiel am Kamera-Handy „Protokoll speichern“ → diese Datei an Claude geben.
  Weil nach jedem Punkt genau ein Aufschlag des Punkt-Teams folgt, ergibt das saubere Trainingsdaten –
  ganz ohne Video und ohne nachträgliches Markieren.
- Wichtig: Das Protokoll liegt nur im Speicher des Kamera-Handys. Die Seite dort nicht neu laden oder
  schließen, bevor gespeichert wurde.

## 3. Genauigkeit verbessern (mit neuen Videos)

1. Spiel aus derselben Perspektive filmen (normale Kamera-App reicht).
2. Video mit `Aufschlaege_markieren.html` markieren (N = naher Aufschlag, F = ferner, S = Satzende).
3. Video + `aufschlaege.json` an Claude geben → Auswertung mit derselben Erkennung wie in der App,
   Schwellwerte bzw. Modell werden neu angepasst, Ergebnis ist eine neue `app/params.json`.
4. Neue `params.json` hochladen (bei Netlify: Ordner `app` erneut hineinziehen) – fertig,
   alle Handys nutzen beim nächsten Öffnen die neue Version.

## Lizenz

Dieses Projekt steht unter der **GNU Affero General Public License v3.0** (AGPL-3.0), siehe `LICENSE`.
Wer die App verändert und anderen über das Internet bereitstellt, muss ihnen auch den geänderten
Quellcode anbieten.

Verwendete Komponenten:

- **YOLO11n** (`app/models/yolo11n.onnx`) von [Ultralytics](https://ultralytics.com/license), AGPL-3.0,
  in das ONNX-Format umgewandelt
- Beim Öffnen der App aus dem Internet geladen, nicht in diesem Repository enthalten:
  onnxruntime-web, MQTT.js und qrcodejs, jeweils unter ihrer eigenen Lizenz
