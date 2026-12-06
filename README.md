# BSI Workload Portal (prototype) - Inova Global Ltd

Single-page web app. The user drops the raw workload export (.xlsx/.csv); everything is processed in the browser - no server, nothing uploaded.

Tabs: Workload overview · Unbooked jobs · Pending reports · Suggested assessors · Download Excel

## Hosting on GitHub Pages
1. Create a repo (private needs GitHub Pro for Pages), add `index.html`.
2. Settings -> Pages -> Deploy from branch -> main / root.
3. Share the https://<user>.github.io/<repo>/ link.

## Editing
Logic lives in src/app.js, layout in src/template.html, lookups (country->region, profit-centre code->region, offline city coordinates) in src/ref.json.
Rebuild index.html with: `python src/assemble.py` (needs node_modules/xlsx/dist/xlsx.full.min.js from `npm install xlsx@0.18.5`).

## Rules
- Pending report = Role TL, Status Booked, audit start 7+ days before the report date
- % unbooked = (Unbooked + Addon days) / all days, by profit centre
- Assessor suggestions: competence and usual working area learnt from past jobs in the file; ranked by scheme experience, client history, distance and monthly load
