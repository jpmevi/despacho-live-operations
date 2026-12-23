# Despacho

Live delivery dispatch on the real streets of Guatemala City. Close a street and watch routes recalculate, orders change hands and arrival times move.

**[Open the live demo](https://despacho-live-operations.vercel.app)** · [Leer en español](README.es.md)

![Closing Boulevard Vista Hermosa: three routes recalculated, one order reassigned](docs/close-a-street.png)

> This is a demonstration project. Couriers, customers, shops, phone numbers and orders are invented. Streets are real and come from OpenStreetMap.

## What it does

- Forty couriers move on real streets, respecting one-way streets and turn restrictions.
- Orders come in on their own and are assigned by detour, load and promised time. Each assignment shows the figures it compared.
- Close a street, start the rain, start rush hour or take a courier offline. Everything is recalculated, nothing is a recording.
- Drag an order to another courier, or use the button and the keyboard. Undo is one click away.
- Go back to any moment of the day and replay it at 1x, 10x or 60x.
- Share a tracking link or QR code. The customer's phone moves in sync with the panel and sees only that order.
- Click a bar in a chart to filter the map and the lists. Export the day to Excel or PDF.
- Spanish and English, with a separate layout for phones.

![Phone layout: street closed, order detail and customer tracking](docs/phone.png)

## How it works

**One engine, two places.** `src/core` is a deterministic discrete-event simulation. Its state is a pure function of the street graph, a seed and a list of events. The panel runs it in a Web Worker and the server runs the same code. The database stores what the visitor did, never positions.

**Routes.** A* over directed edges, so turn restrictions and U-turns are part of the search. Exact distances to six landmarks give tight lower bounds. Rain, rush hour and closures only make streets slower, so those bounds stay valid. Tests compare every result with an exhaustive search.

**Assignment.** The nearest couriers with room are shortlisted. For each one the engine finds the cheapest place for the pickup and the delivery inside the current plan, then scores the added time, the load and any delay it would cause to other customers.

**Choosing a street to close.** The button rehearses up to 18 real closures on the current city, counts their consequences and picks the one that matters most.

**Private tracking.** The link never receives the seed or the other orders. The server runs the city forward and returns only the path and times of that order. That answer stays true until somebody changes the city, so a phone only asks whether the last event number changed.

**Going back in time.** The worker keeps a snapshot every five simulated minutes and replays from the closest one. The same mechanism absorbs an event that arrives late.

**Drawing.** MapLibre draws the city and only renders when the camera moves. Couriers and routes live on their own canvas. If frames arrive late, detail drops automatically. A still image of the map and the moving couriers are on screen before MapLibre loads; on phones it loads with the first touch.

## Security

- Every request is validated with Zod and writes are accepted only from the same origin.
- Each visitor has a private city behind an `HttpOnly`, `Secure`, `SameSite` cookie. Sessions and tracking links are 192-bit random values, stored only as hashes.
- Strict Content Security Policy with a nonce per request.
- Limits per visitor and per city. Cities are unreachable after 24 hours and deleted by a daily job.
- Text that Excel could run as a formula is neutralised on export.

## Run it

```bash
npm install
npm run dev
```

Without `DATABASE_URL` the development server uses a temporary Postgres inside the process, so there is nothing to configure. For production, set `DATABASE_URL` and run `npm run db:deploy`.

```bash
npm test            # routes, assignment, simulation, API and exports
npm run build
npm run test:e2e    # desktop and phone browser tests
```

### Rebuild the map

```bash
pip install osmium
python scripts/extract-city.py guatemala-latest.osm.pbf data/raw/guatemala.json
npm run map:build -- data/raw/guatemala.json
```

## Built with

Next.js, TypeScript, PostgreSQL on Neon, Drizzle, Zod and MapLibre GL.

## Licences

Code: [MIT](LICENSE). Map data: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, [ODbL](https://opendatacommons.org/licenses/odbl/); the files in `public/map` are a derived database under the same licence. Typeface: Overpass, [SIL OFL](public/fonts/OFL.txt).

Made by Juan Pablo Meza.
