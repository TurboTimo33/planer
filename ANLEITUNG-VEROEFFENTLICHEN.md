# Planer kostenlos online stellen und aufs iPhone holen

Ziel: Die App bekommt eine feste Adresse (z. B. `https://deinname.github.io/planer/`), die du auf dem iPhone zum Home-Bildschirm hinzufügst. Danach verhält sie sich wie eine normale App, auch offline.

Kosten: keine. Dauer: etwa 15 Minuten.

---

## Teil A: Was nur du tun kannst (einmalig, ca. 5 Minuten)

1. **GitHub-Konto anlegen**
   - Öffne https://github.com/signup
   - E-Mail, Passwort, Benutzername eingeben. Der Benutzername steht später in der Adresse der App (z. B. `deinname.github.io`). Kurz und ohne Sonderzeichen ist gut.
   - Bestätigungscode aus der E-Mail eingeben.
   - Wenn gefragt wird: „Free“ wählen.

2. **Mir Bescheid sagen**, dass das Konto da ist. Ich übernehme dann den Rest:
   - Ich installiere das GitHub-Werkzeug (`gh`) auf deinem Laptop. Das braucht deine Freigabe und etwa 50 MB Platz.
   - Ich starte die Anmeldung. Dabei öffnet sich ein Browserfenster mit einem 8-stelligen Code. Du klickst nur „Authorize“. Dein Passwort tippst du selbst ein, ich sehe es nicht.

## Teil B: Was ich danach mache (du schaust nur zu)

1. Ein Repository „planer“ in deinem Konto anlegen. Es ist öffentlich, denn GitHub Pages ist nur für öffentliche Repositories kostenlos. Sichtbar ist damit nur der **Programmcode**, **nie deine Daten**. Die liegen ausschließlich auf deinem iPhone.
2. Den Code hochladen.
3. GitHub baut die App automatisch, prüft alle Tests und stellt sie online (Datei `.github/workflows/deploy.yml`). Das dauert 1–2 Minuten.
4. Ich gebe dir die fertige Adresse.

Spätere Änderungen an der App veröffentliche ich genauso. Die App auf dem iPhone holt sich das Update beim nächsten Öffnen selbst.

---

## Teil C: Aufs iPhone holen (2 Minuten)

1. Öffne die Adresse in **Safari**. Wichtig: Safari, nicht Chrome.
2. Tippe unten auf das **Teilen-Symbol** (Quadrat mit Pfeil nach oben).
3. Scrolle und wähle **„Zum Home-Bildschirm“**.
4. Name „Planer“ lassen und **„Hinzufügen“** tippen.
5. Ab jetzt öffnest du den Planer über das Icon auf dem Home-Bildschirm. Er läuft dann im Vollbild und funktioniert auch ohne Internet.

### Wichtig zu deinen Daten

- Die Daten liegen **nur auf dem jeweiligen Gerät**. Laptop und iPhone sind getrennt, solange es keinen Sync gibt.
- Benutze die App auf dem iPhone **immer über das Home-Bildschirm-Icon**, nicht in Safari direkt. Für iOS sind das zwei getrennte Speicher.
- **Backup:** Menü → *Einstellungen und Backup* → *Backup jetzt sichern*. Speichere die Datei in „Dateien“ → iCloud Drive. Die App erinnert dich wöchentlich daran, ganz unaufdringlich.
- **Übertragen** (z. B. Testdaten vom Laptop aufs iPhone): Auf dem einen Gerät „Backup sichern“, auf dem anderen „Backup laden“.

---

## Häufige Fragen

**Kann jemand meine Aufgaben sehen?**
Nein. Online liegt nur der Programmcode. Deine Einträge speichert der Browser auf deinem Gerät. Auch die optionale Siri-Anbindung ist mit einem geheimen Schlüssel geschützt und leert sich nach dem Abholen.

**Was, wenn ich das iPhone wechsle?**
Vorher ein Backup sichern, auf dem neuen iPhone die App hinzufügen und „Backup laden“.

**Kostet das irgendwann etwas?**
Nein. GitHub Pages ist für öffentliche Projekte dauerhaft kostenlos. Auch Supabase (für Siri) hat einen kostenlosen Plan. Ein kostenloses Supabase-Projekt wird nach etwa einer Woche ohne Nutzung pausiert. Wenn du Siri regelmäßig benutzt, passiert das nicht. Falls doch: Im Supabase-Dashboard auf „Restore“ klicken.
