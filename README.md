# Planer

Ein ruhiger, persönlicher Planer, der sich selbst pflegt. Er zeigt immer nur die eine Sache, die jetzt dran ist, und plant alles andere selbst.

- **Online stellen und aufs iPhone holen:** [ANLEITUNG-VEROEFFENTLICHEN.md](ANLEITUNG-VEROEFFENTLICHEN.md)
- **Siri einrichten:** [SIRI-ANLEITUNG.md](SIRI-ANLEITUNG.md)

## Die Regeln, nach denen die App plant

**Startseite:** der Tagesplan: oben „Flexibel“ (Aufgaben ohne Tageszeit), darunter der „Tagesablauf“ chronologisch (Aufgaben mit Uhrzeit oder Tageszeit, Termine, Routinen), daneben (am iPhone darüber) der Bereich **Fokus** mit allen heutigen Aufgaben mit Priorität „hoch“. Abgehaktes bleibt heute durchgestrichen sichtbar.

**Verteilung der Aufgaben** (`src/core/planner.ts`):
1. Termine blockieren Dauer plus Hin- und Rückweg und werden nie verschoben.
2. Routinen zählen zum Tagesbudget. An vollen Tagen entfallen zuerst Routinen mit Priorität „gering“, dann „mittel“; „hoch“ entfällt nie.
3. Von Hand festgelegte Tage (oder der Tag des nächsten Schritts) werden respektiert.
4. Alle anderen Aufgaben werden sortiert: Deadline in ≤ 7 Tagen → Priorität → Deadline → Alter. „Gering“ zählt nach 14 Tagen wie „mittel“. Jede kommt auf den frühesten Tag mit freiem Zeitbudget (und unter der Höchstzahl Aufgaben pro Tag, Standard 5).
5. Deadlines werden nie überschritten. Passt eine Aufgabe nicht mehr davor, wird der Tag überbucht und die App warnt.

**Tageswechsel** (`src/core/ops.ts → rollover`): Offene Aufgaben vergangener Tage werden beim Öffnen neu eingeplant, der Zähler „verschoben“ steigt um 1 (auch nach mehreren Tagen Pause nur um 1). Ab 3 fragt die App nach. Gewohnheiten verfallen, Pflichten bleiben offen, ohne sich zu stapeln. „Alle X Tage“ rechnet ab dem letzten Erledigen. Vergangene Termine wandern ins Archiv.

**Vertrauen:** Nichts wird automatisch gelöscht. Jede Änderung, auch die automatische, lässt sich rückgängig machen (Einstellungen → Verlauf). Gelöschtes findet die Suche und kann es wiederherstellen.

## Für Entwickler

```bash
npm install
npm run dev      # Entwicklungsserver
npm test         # Tests der Planungslogik (Vitest)
npm run build    # Produktions-Build nach dist/
```

| Ordner | Inhalt |
|---|---|
| `src/core/` | Reine Logik ohne Oberfläche: Planer, Routinen, Tageswechsel, Eingabe-Erkennung, .ics, Ziele. Mit Tests. |
| `src/data/` | Datenschicht hinter der Schnittstelle `Repository` (IndexedDB), Backup, Siri-Anbindung (Supabase). Ein späterer Sync bekommt eine zweite `Repository`-Implementierung. |
| `src/state/` | App-Zustand: jede Änderung als `commit` mit Rückgängig-Schnappschuss. |
| `src/ui/` | React-Ansichten. |

PWA über `vite-plugin-pwa` (offline-fähig), Veröffentlichung per GitHub Actions auf GitHub Pages (`.github/workflows/deploy.yml`).
