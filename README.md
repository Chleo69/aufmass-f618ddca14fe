# Aufmaß

Offlinefähige Progressive Web App zum Erstellen einfacher Grundrisse per Spracheingabe.

## Lokal testen

Mit Python:

```bash
python3 -m http.server 8080
```

Dann `http://localhost:8080` öffnen. Alternativ `npx serve`.

## GitHub Pages

1. Repository auf GitHub erstellen und die Dateien auf den Branch `main` (Root) hochladen.
2. Unter **Settings > Pages** als Quelle **Deploy from a branch** wählen, `main` und `/ (root)` auswählen.
3. Bei einem Repository-Unterpfad wie `/aufmass/` wird die App über diesen relativen Pfad ausgeliefert. Alle Dateien und Links sind dafür relativ angelegt.

## Installation auf dem iPhone

In Safari die App öffnen, **Teilen** antippen und **Zum Home-Bildschirm** wählen.

## Sprachbefehle

- Geradeaus: „Linie 132“, „Gerade 132“, „Weiter 132“, „Vor 132“
- Rechteckige Drehung: „Rechts 24“, „Links 150“
- Winkel: „45 Grad rechts 80“, „Winkel 45 rechts 80“
- Nur drehen: „Drehe rechts 45“, „Drehe links 30“
- Mehrere Befehle: mit „dann“, „und dann“, „danach“, Komma, Semikolon oder neuer Zeile
- Abschließen: „Schließen“ oder „Abschließen“
- Rückgängig: „Zurück“, „Rückgängig“, „Lösche letzte“
- Neu: „Neu“, „Alles löschen“

Beispiele: „Gerade 400 dann rechts 300 dann rechts 400 dann rechts 300 dann schließen“ oder „Ein Meter fünfzig, 45 Grad rechts 80“. Maßeinheiten sind cm, m/meter, mm/millimeter und zentimeter; ohne Einheit gilt cm.

## Daten und Sicherheit

Alle Projekte werden lokal auf dem Gerät gespeichert. Die App nutzt keine Cloud und keine externe Abhängigkeit. Dennoch sollte regelmäßig ein JSON-Backup über **JSON** exportiert und sicher verwahrt werden.

## Updates

Nach jeder Änderung:

```bash
git add -A
git commit -m "Änderung"
git push
```

Die Cache-Version in `sw.js` wird vor jedem Commit automatisch erhöht. Alternativ kann sie auch manuell mit `node tools/bump-cache.js` erhöht werden.
