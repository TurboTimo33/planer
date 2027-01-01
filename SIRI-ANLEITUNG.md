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

## 3. Den Kurzbefehl bauen (iPhone, 10 Min)

Öffne die App **Kurzbefehle** → **+** (neuer Kurzbefehl) → oben den Namen auf **`Neuer Eintrag`** setzen. Genau dieser Name ist der Satz, den du zu Siri sagst.

Füge die Aktionen in dieser Reihenfolge hinzu. Über die Suchleiste unten findest du jede Aktion per Name:

| # | Aktion | Einstellung |
|---|---|---|
| 1 | **Text** | leer lassen |
| 2 | **Variable konfigurieren** | Name: `Wann` (Wert: Text aus 1) |
| 3 | **Text** | leer lassen |
| 4 | **Variable konfigurieren** | Name: `Prio` |
| 5 | **Nach Eingabe fragen** | Frage: `Was soll ich notieren?` · Typ: Text |
| 6 | **Variable konfigurieren** | Name: `Name` (Wert: *Angegebene Eingabe*) |
| 7 | **Aus Menü auswählen** | Frage: `Aufgabe, Termin oder Idee?` · Optionen: `Aufgabe`, `Termin`, `Idee` |
| 7a | unter **Aufgabe**: **Text** `Aufgabe` → **Variable konfigurieren** `Art` · dann **Nach Eingabe fragen** `Priorität? Sag hoch, mittel, gering oder weiter.` → **Variable konfigurieren** `Prio` |
| 7b | unter **Termin**: **Text** `Termin` → **Variable konfigurieren** `Art` · dann **Nach Eingabe fragen** `Wann? Zum Beispiel Mittwoch 15 Uhr.` → **Variable konfigurieren** `Wann` |
| 7c | unter **Idee**: **Text** `Idee` → **Variable konfigurieren** `Art` |
| 8 | **Inhalte von URL abrufen** | siehe unten |
| 9 | **Text sprechen** | `Notiert.` |

**Einstellungen für Aktion 8 („Inhalte von URL abrufen“):**

- URL: deine Project URL (in der App: „URL kopieren“) mit `/rest/v1/rpc/siri_add` dahinter, also `https://DEIN-PROJEKT.supabase.co/rest/v1/rpc/siri_add`
- Auf **„Mehr anzeigen“** tippen
- Methode: **POST**
- Header hinzufügen:
  - `apikey` → dein API-Schlüssel (in der App: Einstellungen → „API-Schlüssel kopieren“)
  - `Content-Type` → `application/json`
- Hauptteil der Anfrage: **JSON**, fünf Felder (alle Typ *Text*):
  - `secret` → dein **Siri-Schlüssel** (in der App: Einstellungen → „Siri-Schlüssel kopieren“)
  - `title` → Variable **Name**
  - `kind` → Variable **Art**
  - `when_text` → Variable **Wann**
  - `priority` → Variable **Prio**

Fertig. Optional: In den Kurzbefehl-Einstellungen (ⓘ) **„Auf Sperrbildschirm erlauben“** aktivieren, sonst musst du im Auto erst entsperren.

## 4. Testen

1. **Zu Hause:** „Hey Siri, neuer Eintrag“ → „Mail an Anna“ → „Aufgabe“ → „weiter“. Siri sagt „Notiert.“
   Planer öffnen: Unten erscheint kurz *Von Siri: „Mail an Anna“*, die Aufgabe ist eingeplant.
2. **Termin:** „Hey Siri, neuer Eintrag“ → „Friseur“ → „Termin“ → „Mittwoch 15 Uhr“.
   Im Planer: Der Termin steht am Mittwoch um 15 Uhr. Wenn er dran ist, bietet die Jetzt-Ansicht **„In den Kalender“** an (Erinnerung aufs iPhone).
3. **Im Auto (CarPlay oder Freisprechen):** dasselbe, nur mit Siri-Taste am Lenkrad oder „Hey Siri“. Prüfe danach im Stand, ob der Eintrag angekommen ist.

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
