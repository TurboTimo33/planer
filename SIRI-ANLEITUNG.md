# „Hey Siri, neuer Eintrag“ einrichten

So funktioniert es: Der Kurzbefehl schickt deinen Eintrag an einen kleinen, kostenlosen Online-Speicher (Supabase). Der Planer holt ihn beim nächsten Öffnen ab: Aufgaben werden eingeplant, Termine angelegt, Ideen kommen in den Backlog. Danach wird er online gelöscht. Zugriff hat nur, wer den geheimen Schlüssel kennt.

Dauer: etwa 20 Minuten, einmalig. Voraussetzung: Der Planer ist online und auf dem iPhone installiert (siehe ANLEITUNG-VEROEFFENTLICHEN.md).

---

## 1. Supabase-Projekt anlegen (am Laptop, 5 Min)

1. Öffne https://supabase.com und klicke **„Start your project“**.
2. Melde dich an. Am einfachsten mit **„Continue with GitHub“**, wenn du das GitHub-Konto schon hast.
3. **„New project“**:
   - Name: `planer-siri`
   - Database Password: **„Generate a password“** klicken. Das Passwort brauchst du später nicht, du kannst es aber in deinem Passwort-Manager speichern.
   - Region: **Central EU (Frankfurt)**
   - Plan: **Free**
4. **„Create new project“**. Warte etwa 1 Minute, bis das Projekt bereit ist.

## 2. Online-Sicherung und Siri in der App verbinden (2 Min)

Im Planer: Menü → **Einstellungen und Backup** → **Online-Sicherung und Siri** → **Neu einrichten**. Die App führt dich durch drei Schritte:

1. **SQL kopieren** → in Supabase links **SQL Editor** → einfügen → **Run** (Ergebnis: „Success. No rows returned“).
2. **Project URL** einfügen (steht ganz oben auf der Supabase-Projektseite).
3. **API-Schlüssel** einfügen (Supabase → Project Settings → API Keys → „publishable“ bzw. „anon public“).

Dann **Verbinden**. Ab jetzt sichert die App automatisch und verschlüsselt. **Kopiere danach den Sicherungscode** und lege ihn sicher ab (z. B. in der App „Passwörter“).

Auf einem weiteren Gerät (z. B. Laptop): dieselbe Stelle → **Ich habe einen Sicherungscode** → Code einfügen → **Daten wiederherstellen**.

## 3. Den Kurzbefehl bauen (iPhone, ca. 5 Min)

Vorher im Planer unter Einstellungen → „Online-Sicherung und Siri“ → Abschnitt **Siri** bereitlegen: **„URL kopieren“**, **„API-Schlüssel kopieren“**, **„Siri-Schlüssel kopieren“** (jeweils kopieren, wenn du sie unten einfügst).

App **Kurzbefehle** → **+** → oben den Namen auf **`Neuer Eintrag`** setzen. Dann drei Aktionen hinzufügen (unten über die Suche):

1. **Nach Eingabe fragen**: Frage `Was soll ich notieren?`, Eingabetyp **Text**.
2. **Inhalte von URL abrufen**:
   - URL: deine Project URL + `/rest/v1/rpc/siri_add`, also `https://qjcrurnjjwcxxunyzezn.supabase.co/rest/v1/rpc/siri_add`
   - auf den Pfeil/„Mehr anzeigen“ tippen → Methode **POST**
   - **Header** hinzufügen: `apikey` → API-Schlüssel einfügen. Zweiter Header: `Content-Type` → `application/json`
   - **Hauptteil der Anfrage: JSON** mit zwei Feldern (Typ Text):
     - `secret` → Siri-Schlüssel einfügen
     - `title` → die Variable **Angegebene Eingabe** (aus Schritt 1) auswählen
3. **Text sprechen**: `Notiert.`

Fertig. Empfohlen: In den Details des Kurzbefehls (ⓘ) **„Auf Sperrbildschirm verwenden“** erlauben, damit es im Auto ohne Entsperren geht.

**Was du sagen kannst** (die App erkennt es selbst):

| Du sagst | Ergebnis |
|---|---|
| „Mail an Prof Müller“ | Aufgabe |
| „Friseur Mittwoch 15 Uhr“ | Termin (mit Hinweis auf Kalender-Export) |
| „Hausarbeit abgeben bis Freitag“ | Aufgabe mit Deadline |
| „Wäsche morgen“ | Aufgabe für morgen |
| „Wichtig Steuer machen“ | Aufgabe mit Priorität hoch |
| „Idee Spanisch lernen“ | Backlog |

## 4. Testen

1. **Zu Hause:** „Hey Siri, neuer Eintrag“ → „Mail an Anna“. Siri sagt „Notiert.“ Planer öffnen: Unten erscheint kurz *Von Siri: „Mail an Anna“*.
2. **Termin:** „Hey Siri, neuer Eintrag“ → „Friseur Mittwoch 15 Uhr“. Im Planer steht der Termin am Mittwoch, 15 Uhr.
3. **Im Auto** (CarPlay oder Freisprechen): dasselbe per Siri-Taste am Lenkrad oder „Hey Siri“. Danach im Stand prüfen, ob es angekommen ist.

## Wenn etwas nicht klappt

| Problem | Lösung |
|---|---|
| Siri sagt „Es ist ein Fehler aufgetreten“ | URL prüfen (endet auf `/rest/v1/rpc/siri_add`?), Header `apikey` korrekt? |
| Fehlermeldung `unauthorized` | Der `secret` im Kurzbefehl muss genau dem Siri-Schlüssel aus dem Planer entsprechen. Neu kopieren. |
| Eintrag kommt nicht im Planer an | Planer schließen und neu öffnen (er holt beim Öffnen ab). Einstellungen → „Siri testen“. |
| Termin wird als Aufgabe statt als Termin angelegt | Die Uhrzeit wurde nicht erkannt. Sag sie z. B. als „15 Uhr“ oder „15:30“. Der Originaltext steht in den Notizen. |
| Supabase meldet „Project paused“ | Das passiert nach etwa einer Woche ohne Nutzung. Im Dashboard „Restore project“ klicken. |

## Sicherheit

- Die Tabellen sind gesperrt (Row Level Security ohne Freigaben). Lesen, Schreiben und Löschen geht nur über drei Funktionen, die den geheimen Schlüssel prüfen.
- Online liegt ein Eintrag nur so lange, bis der Planer ihn abholt. Danach wird er gelöscht.
- Die Tabellen sind gesperrt, Zugriff nur über Funktionen, die den Schlüssel prüfen. Die Online-Sicherung ist zusätzlich auf deinem Gerät verschlüsselt, der Siri-Schlüssel kann sie nicht entschlüsseln.
