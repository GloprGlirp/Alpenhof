# Alpenhof – Landwirtschafts-Simulator (Prototyp 0.1)

Browser-Multiplayer-Landwirtschaftssimulation in Österreich (Three.js + Node.js/Socket.io).
Arbeitstitel „Alpenhof", weil „Farming Simulator" eine geschützte Marke ist.

## Starten
```bash
npm install
npm start            # http://localhost:3000
```

## Neu in 0.4
- Hof-NPC **Resi (Hofköchin)**: läuft nach der Spieluhr über den Hof (für alle Spieler gleich), kocht um 6, 11 und 17:30 Uhr im Bauernhaus (Kaminrauch, Licht in der Küche, Tagesmenü über dem Haus) und schläft ab 21 Uhr
- Resi hat zwei Kugeln (Bauch und Rücken), deren Radius exponentiell mit den Hektar des Hofes wächst: r = 0,12 m · 1,045^ha (max. 0,95 m)
- Detailliertere Figuren: Gesicht, Haare, Kappe/Trachtenhut/Kopftuch, kariertes Hemd, Latzhose, Arme mit Händen, Stiefel, Arm-Animation; jeder Spieler hat ein eigenes Outfit

## Neu in 0.3
- 25 Maschinen: Traktoren 75 V Schmalspur, 90, 145, 160 Forst, 185, 250, 310, 400 PS; 3-Schar-Pflug, Grubber
- **Forst**: 6 Waldparzellen (~3.000 Fichten, Hofwald West gehört dem Hof). Fällen mit Motorsäge (zu Fuß, F) oder Harvester → Holzpolter → Forwarder oder Forsttraktor + Rückewagen (F laden) → Sägewerk Pichler (K). Bäume wachsen nach 20 Spieltagen nach
- **Weinbau**: 2 Weingärten mit Wachstumsstufen. Rebmulcher (nach der Lese) → Austrieb … Lesereif; Sprühgerät und Laubschneider je +15 % Ertrag; Traubenvollernter → Kipper → Weinkellerei (K)
- Händler mit Kategorien, Grundstücke-Tab für Felder, Wald und Weingärten; Preise für Weizen, Trauben und Holz schwanken täglich
- Bäume blockieren Fahrzeuge (durch den Wald nur auf Lücken/Rückegassen)

## Neu in 0.2
- Größere Map (~2,3 × 2,3 km, 14 Felder, ~45 ha) mit weichen Spline-Straßen, Straßendorf mit Kirche, Kreuzung, Händler
- `node tools/check-map.mjs` prüft, dass nichts auf Straßen steht und Felder sich nicht überlappen
- Einladen-Button (I): Raumcode + Einladungslink `/?join=CODE`
- Händler (L): Traktoren (90/145/310 PS), Mähdrescher, Pflüge, Drillmaschinen, Kipper kaufen – privat oder aus der Hofkasse; Felder von überall kaufen
- Private Fahrzeuge kann nur der Besitzer fahren/ankoppeln; alte Spielstände werden automatisch auf die neue Map migriert

## Was drin ist (Vertical Slice laut Asset-Dokument, Abschnitt 15)
- **Räume**: Raum erstellen/beitreten per 6-stelligem Code, öffentliche Raumliste, max. 8 Spieler
- **Speichern**: Spielstand pro Raum (Felder, Geld, Fahrzeuge, Uhrzeit) alle 15 s. Spieler bekommen beim Wiederkommen ihr Konto zurück (Schlüssel im localStorage)
- **Besitz gemischt**: Hof-Felder + Hofkasse (gemeinsam) und private Felder + Privatkonto. Erlöse gehen an den Besitzer des Feldes, von dem das Korn stammt
- **Realistischer Weizen-Kreislauf**: pflügen → säen → 5 Wachstumsstufen → dreschen → überladen → verkaufen
- Echte Größenordnungen: 180 kg/ha Saatgut, ~7,5 t/ha Ertrag, ~220 €/t (täglich schwankend), Diesel nach Strecke und Last, Arbeitsgeschwindigkeiten (Pflug 12 km/h, Drille 15 km/h, Mähdrescher 9 km/h), Leistungsbedarf (6-Schar-Pflug braucht 120 PS, der 90-PS-Traktor schafft ihn nicht)
- **Fahrzeuge**: Alpentrac 145, Alpentrac 90 Kompakt, Mähdrescher mit 6-m-Schneidwerk, 6-Schar-Pflug, 3-m-Drillmaschine, Tandem-Kipper 12 t (fiktive Marken)
- **Map**: Hof mit Bauernhaus (Holzbalkon), Maschinenhalle, Silo, Kuhstall, Dorf mit Zwiebelturm-Kirche, Getreideannahme, Weingarten, Fichtenwald, Weide, Alpenpanorama, Tag/Nacht
- Weinbau, Forst und Tierwirtschaft sind auf der Map schon da und als „Phase 2" markiert

## Assets
Alle Modelle sind derzeit **prozedurale Platzhalter** im Meter-Maßstab (public/js/models.js), aufgebaut wie im
Asset-Dokument (getrennte Räder/Lenkung/Kippmulde/Schneidwerk mit Pivots). Echte GLB-Modelle aus Blender
können später 1:1 statt der Funktionen `tractor()`, `trailer()` usw. geladen werden.

## Hosting auf Render
- Build: `npm install`, Start: `npm start`
- Ohne `DATABASE_URL` wird in `./data` gespeichert → auf Render Free **nicht dauerhaft** (weg bei Neustart/Deploy)
- Mit `DATABASE_URL` wird die Tabelle `alpenhof_rooms` angelegt. Du kannst dafür deine **bestehende** Render-Postgres
  nutzen (eigene Tabelle, keine Konflikte mit anderen Projekten)
- Optional `ALLOWED_ORIGINS=https://deine-domain.at` wenn die Seite über eine andere Domain läuft

## Sicherheit (nach deiner Checkliste)
- Server ist autoritativ: Geld, Preise, Füllstände, Feldzustände, Besitz werden nur serverseitig berechnet
- Bewegungen werden auf Maximalgeschwindigkeit geprüft (kein Teleport), Arbeit nur in Werkzeugnähe und mit erlaubter Geschwindigkeit
- Beträge: nur positive Ganzzahlen, keine negativen Einzahlungen; Feldkauf nur wenn frei und bezahlbar
- Namen/Chat: Unicode-Normalisierung, Steuer-/Bidi-Zeichen entfernt, Längenlimit; Ausgabe nur per `textContent` (kein XSS)
- WebSocket-Origin-Check, Rate-Limits pro Verbindung (Events, Arbeit, Chat, Beitreten) und für `/api/rooms`, 16-KB-Nachrichtenlimit
- Spieler-Token per `crypto.randomBytes`, Raumcodes per `crypto.randomInt`; öffentliche Spieler-IDs getrennt vom geheimen Token
- Strenge Content-Security-Policy, keine Inline-Skripte, keine Secrets im Client, `.env` in `.gitignore`
- Datenschutz-/Nutzungsbedingungs-Vorlage unter `/datenschutz.html` (Betreiberdaten noch eintragen!)

## Nächste Schritte (Vorschlag)
1. Echtes GLB-Modell für den Mittelklasse-Traktor (Qualitätsstandard)
2. Düngung + Grubber, weitere Kulturen (Mais, Gerste, Raps)
3. Phase 2: Weinbau (Lese → Presse → Keller), Forst (Fällen, Rücken, Sägewerk), Kühe (Futter, Milch, Molkerei)
4. Maschinenhändler (Fahrzeuge kaufen), Gelände mit Höhen
