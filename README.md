# RouteWise

```text
██████╗  ██████╗ ██╗   ██╗████████╗███████╗██╗    ██╗██╗███████╗███████╗
██╔══██╗██╔═══██╗██║   ██║╚══██╔══╝██╔════╝██║    ██║██║██╔════╝██╔════╝
██████╔╝██║   ██║██║   ██║   ██║   █████╗  ██║ █╗ ██║██║███████╗█████╗
██╔══██╗██║   ██║██║   ██║   ██║   ██╔══╝  ██║███╗██║██║╚════██║██╔══╝
██║  ██║╚██████╔╝╚██████╔╝   ██║   ███████╗╚███╔███╔╝██║███████║███████╗
╚═╝  ╚═╝ ╚═════╝  ╚═════╝    ╚═╝   ╚══════╝ ╚══╝╚══╝ ╚═╝╚══════╝╚══════╝
```

[![Live Demo](https://img.shields.io/badge/Demo-Live_on_Vercel-success?style=flat&logo=vercel)](https://routewise-seven.vercel.app)
[![CI](https://github.com/TakshakSinghania/routewise/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/TakshakSinghania/routewise/actions/workflows/ci.yml)
[![Backend tests](https://img.shields.io/badge/backend_tests-285_passing-brightgreen?style=flat&logo=jest)](#tests)
[![Frontend tests](https://img.shields.io/badge/frontend_tests-15_passing-brightgreen?style=flat&logo=vitest&logoColor=white)](#tests)

[![Node.js](https://img.shields.io/badge/Node.js-20.19%2B_%7C_22.12%2B-5FA04E?style=flat&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/github/package-json/dependency-version/TakshakSinghania/routewise/react?filename=frontend%2Fpackage.json&style=flat&logo=react&label=React&color=61DAFB)](https://react.dev/)
[![MapLibre GL](https://img.shields.io/github/package-json/dependency-version/TakshakSinghania/routewise/maplibre-gl?filename=frontend%2Fpackage.json&style=flat&logo=maplibre&label=MapLibre%20GL&color=396CB2)](https://maplibre.org/)

> [!IMPORTANT]
> **GRAPH OPTIMIZATION ENGINE**
>
> **RouteWise** is a full-stack route planning and stop-order optimization engine running on real
> **OpenStreetMap** road networks, drawn on a **MapLibre GL** map with **OpenFreeMap** vector tiles.
> The algorithms are built from scratch: **Dijkstra** and **A\*** on a custom binary **`MinHeap`**,
> and multi-stop ordering — an asymmetric, one-way-aware **Traveling Salesperson Problem** — solved
> with **Nearest Neighbor** and **2-opt** and checked against an **exact branch-and-bound** optimum
> for up to 8 movable stops. Every search can be replayed node by node on the map.
>
> Dijkstra and A\* are exact, and the server refuses to answer if they ever disagree; Nearest
> Neighbor and 2-opt are heuristics and labelled as such. Routes measure road distance, not travel
> time, within five bundled city areas of about 2.2 × 1.7 km each.

Live demo: <https://routewise-seven.vercel.app>

## Table of Contents

- [What you can do](#what-you-can-do)
  - [Routing areas](#routing-areas)
- [Architecture](#architecture)
- [Algorithms](#algorithms)
- [API](#api)
- [Running locally](#running-locally)
  - [Environment variables](#environment-variables)
  - [Tests](#tests)
  - [Rebuilding the road data](#rebuilding-the-road-data)
- [Deploying](#deploying)
- [Limitations](#limitations)
- [License](#license)

## What you can do

- **Plan a route** — search for real places (inside the routing area), type coordinates, or click
  the map. Add up to 10 stops, reorder, remove, swap start and destination, or make a round trip.
  Drag a marker to move a stop. Every point is snapped to the nearest road node.
- **See the result** — total road distance, per-leg distances, nodes settled, measured search time.
  One-way streets are respected.
- **Replay the search** — watch Dijkstra or A\* settle nodes, grow its search tree and push its
  frontier, with play / pause / step / reset / speed and a scrubber. Both algorithms run on every
  leg, so the panel compares the nodes each one needed for the same distance.
- **Optimise the stop order** — compares your order, Nearest Neighbor, Nearest Neighbor + 2-opt, and
  (up to 8 movable stops) the exact optimum, all on the same one-way-aware road distance table.
  Shows distance saved and the percentage, the time of each step, and the 2-opt progress. One
  click applies the optimised order.
- **Inspect the road graph** — overlay every edge the router uses, one-way streets in orange (with
  arrows when zoomed in).
- **Share** — the URL always encodes the city, stops, round-trip setting and algorithm.

### Routing areas

The road graphs are bundled extracts of OpenStreetMap (≈2.2 × 1.7 km each):

| City | Area | Road nodes |
|---|---|---|
| New York | Lower Manhattan | 5,746 |
| London | Covent Garden & South Bank | 6,380 |
| Paris | Île de la Cité & Le Marais | 4,601 |
| Tokyo | Shibuya | 6,206 |
| Seoul | Jung-gu & Jongno | 4,436 |

Points more than 500 m from the area's road network are refused with an explanation.

## Architecture

```
frontend/  React 19 + Vite, MapLibre GL (OpenFreeMap vector tiles)
  src/App.jsx              state, API calls, layout (side panel / mobile bottom sheet)
  src/map/MapView.jsx      map, markers, route + road-graph layers
  src/map/searchOverlay.js canvas that draws the search replay over the map
  src/lib/playback.js      replay model: legs on one timeline, frontier at any step
  src/lib/stops.js         stop list operations, shareable-link encoding
  src/components/          stop search box, route summary, search replay, optimiser panels

backend/   Node.js + Express 5 (no database)
  dsa/heap.js              binary MinHeap
  dsa/graph.js             adjacency-list graph, Kosaraju strongly connected components
  dsa/shortestPath.js      best-first search core → Dijkstra, A*; one-to-many Dijkstra
  dsa/tsp.js               Nearest Neighbor, 2-opt, exact branch and bound, planStops
  services/cityGraphs.js   loads data/map_*.json at startup, snapping, compact network export
  services/geocoder.js     place search proxy (Photon), cached, with timeouts
  routes/api.js            HTTP API
  middleware/rateLimiter.js token bucket per client (IPv6 grouped by /64)
  scripts/downloadMaps.js  rebuilds the road graphs from OpenStreetMap (Overpass API)
```

**Data flow.** The browser never talks to OpenStreetMap services directly except for basemap tiles.
Place search goes through the backend, which restricts results to the routing area, caches them
and rate-limits them, so the public geocoder sees modest, polite traffic. Routing runs entirely on
the backend's in-memory graphs (built once at startup, ~40 ms per city).

**Why no database.** The previous version stored "saved routes" in SQLite behind an admin key that
the UI never used. Routes are now shareable links instead: nothing to store, nothing to secure,
and no native SQLite build on deploy.

**Search replay.** For each leg, `/api/route` runs Dijkstra and A\* twice: once timed, once
recording a trace (the order nodes were settled, each node's parent, and when each node entered
the frontier). Traces refer to nodes by index; the browser fetches the city's node coordinates once
(`/api/cities/:id/network`, ~65 kB gzipped) and draws frames on a canvas, converting Web Mercator to
screen with one scale and offset per frame. Only the route changes the MapLibre sources, so replay
never stalls the map.

## Algorithms

All weights are road-segment lengths in metres (Haversine between consecutive OSM nodes).

| Algorithm | Where | Time | Notes |
|---|---|---|---|
| MinHeap | `dsa/heap.js` | push/pop O(log n) | array-backed binary heap with a priority function |
| Dijkstra | `dsa/shortestPath.js` | O((V+E) log V) | lazy deletion (stale entries skipped on pop), stops when the goal is settled |
| A\* | `dsa/shortestPath.js` | O((V+E) log V) | f = g + Haversine distance to goal; consistent because every edge is at least as long as the straight line between its ends (verified by tests on all bundled data) |
| One-to-many Dijkstra | `dsa/shortestPath.js` | O((V+E) log V) per source | builds the n × n stop distance table with n searches, not n² |
| Nearest Neighbor | `dsa/tsp.js` | O(n²) | greedy construction from the start |
| 2-opt | `dsa/tsp.js` | O(n³) per pass | reverses route sections; re-measures the whole route for each candidate because on one-way roads reversing a section changes every leg inside it |
| Exact order | `dsa/tsp.js` | O((n−1)!) worst case | branch and bound over every order; used only with ≤ 8 movable stops |

Dijkstra and A\* are exact; the server refuses to answer if they ever disagree. Nearest Neighbor
and 2-opt are heuristics, labelled as such in the UI. Choosing the order is an asymmetric TSP: the
start is fixed, and either the route returns to it (round trip) or the destination is fixed too.

Stops snap only to the city's largest strongly connected component, so any stop can reach any
other; one-way stubs cut off at the map edge stay in the graph for routing but never host a stop.

## API

Base URL `http://localhost:5001/api`. JSON in and out; errors are `{ "error": "message" }` with
`400` (invalid input, point outside the area), `404`, `413` (body over 100 kB), `422` (no road
path), `429` (rate limited, with `Retry-After`), `502/504` (place search provider failed / timed
out) or a generic `500`. Coordinates are `{ lat, lng }`; paths are `[lat, lng]` pairs. Requests that
take a city use `cityId` (default `new_york`).

| Method & path | Body / query | Returns |
|---|---|---|
| `GET /cities` | | `{ cities: [{ id, name, area, bounds, center, nodes, edges }] }` |
| `GET /cities/:cityId/network` | | `{ nodes: [lat, lng, …], segments: [a, b, oneway, …] }` (cacheable) |
| `POST /snap` | `{ cityId, lat, lng }` | `{ lat, lng, snapDistance }` |
| `POST /route` | `{ cityId, stops: 2–10, roundTrip? }` | `{ stops, distance, legs: [{ from, to, distance, dijkstra, astar }] }`; each algorithm: `{ distance, nodesVisited, timeMs, path, trace }` |
| `POST /optimize` | `{ cityId, stops: 3–25, roundTrip? }` | `{ original, nearestNeighbor, optimized: { order, distance, timeMs, moves, steps }, exact \| null, matrixMs, legs, path }` |
| `GET /geocode` | `?cityId=&q=` (2–100 chars) | `{ results: [{ id, name, detail, kind, lat, lng }] }` |
| `GET /health` (no `/api`) | | `{ status: "ok" }` |

Without `roundTrip`, `/optimize` keeps the last stop as the destination and needs at least two stops
between start and destination.

## Running locally

Requires Node.js 20.19+ or 22.12+ (the frontend toolchain, Vite 8, needs it; the backend runs on any Node 20+).

```bash
git clone https://github.com/TakshakSinghania/routewise.git
cd routewise
```

```bash
cd backend && npm install && npm run dev
```

The API listens on <http://localhost:5001>. In a second terminal:

```bash
cd frontend && npm install && npm run dev
```

Open <http://localhost:5173>. In development Vite forwards `/api` to the backend, so no CORS or
environment setup is needed.

### Environment variables

Backend (`backend/.env`, see `.env.example`; all optional):

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5001` | HTTP port (5000 is taken by AirPlay on macOS) |
| `CORS_ORIGINS` | production frontend + Vite ports 5173/4173 on localhost | comma-separated exact origins allowed to call the API from a browser |
| `TRUST_PROXY_HOPS` | unset (off) | number of reverse proxies in front of the app, for per-client rate limiting; a wrong value lets clients spoof their IP, so set it only after checking your proxy chain |
| `GEOCODER_URL` | `https://photon.komoot.io/api/` | Photon-compatible search endpoint (self-host for heavier traffic) |
| `OVERPASS_URL` | `https://overpass-api.de/api/interpreter` | used only by `npm run download-maps` |

Frontend (build time):

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `/api` | API base URL in production builds, e.g. `https://api.example.com/api` |
| `VITE_MAP_STYLE_URL` | OpenFreeMap Positron | any MapLibre style URL |
| `API_PROXY_TARGET` | `http://localhost:5001` | where `vite dev`/`vite preview` forward `/api` |

No API keys are needed anywhere.

### Tests

```bash
cd backend && npm test        # Jest + Supertest
cd frontend && npm test       # Vitest
cd frontend && npm run build  # production build
node backend/scripts/smoke.mjs http://localhost:5001   # end-to-end against a running server
```

The backend suite checks Dijkstra and A\* against an independent Bellman-Ford on 40 random directed
graphs (every reachable pair, unreachable pairs, valid edge-by-edge paths), one-way streets,
disconnected graphs, zero-weight cycles, heap order against a sorted array, search-trace
consistency, the exact optimiser against an unpruned brute force, 2-opt local optimality on
asymmetric distances, stop plans on every bundled city re-measured with A\*, edge weights vs.
straight-line length on all data, and the HTTP API (validation, errors, geocoder failures and
caching, CORS, security headers, rate limits, startup), and the map importer (one-way rules; failed or truncated Overpass replies never overwrite data) — 285 tests. The frontend suite (15 tests)
covers stop editing, the shareable-URL format (including malformed and out-of-area stops) and the
search-replay timeline, and waiting for a sleeping server at startup.

### Rebuilding the road data

```bash
cd backend && npm run download-maps            # all cities
cd backend && npm run download-maps -- london  # one city
```

The importer keeps only roads open to cars (no `access`/`motor_vehicle=no|private`, no areas) and
reads direction from `oneway:motor_vehicle`, then `oneway:vehicle`, then `oneway`:
`yes`/`true`/`1` one way along the way, `-1`/`reverse` one way against it, `no`/`false`/`0` both
ways; untagged roundabouts and motorways are one way. Ways tagged `reversible` or `alternating`
change direction during the day, so they are left out rather than guessed. Each city's file is
written only after its download succeeds, via a temporary file and a rename; an HTTP error, a
network failure, a non-JSON or cut-off body, a 200 reply carrying a runtime-error `remark`
(Overpass's way of reporting a truncated result) or a reply with no roads stops the run and
leaves the existing files untouched. If the public
server is busy, retry later or point `OVERPASS_URL` at another Overpass instance.

## Deploying

Any Node host works for the backend (`npm start`) and any static host for the frontend
(`npm run build` → `dist/`). Set `VITE_API_URL` on the frontend build and `CORS_ORIGINS` on the
backend to the frontend's exact origin.

## Limitations

- **Small areas.** Each city covers a few square kilometres; routing outside them is refused.
  Roads are cut at the area's edge, so a route can't leave the box and come back, and it can be
  longer than the real best route near the boundary. One-way stubs cut off at the edge stay in the
  graph for routing, but stops snap only to its largest strongly connected part.
- **Distance, not time.** The graphs carry no speed limits or traffic, so no travel time is shown,
  and a "shortest" route may use a slow side street over a fast main road.
- **Not modelled:** turn restrictions (no left turn, no U-turn), time-of-day or vehicle-type access
  (`oneway:conditional`, `access:conditional`, bus lanes), barriers and gates on otherwise open roads.
- **Bundled data predates the current importer.** The shipped graphs (`backend/data/map_*.json`,
  November 2026) were built by the previous importer, which differs from today's rules:
  - only `oneway=yes` made a road one way, so `oneway=-1`/`reverse` streets, `oneway=true`/`1`,
    roundabouts and motorways not also tagged `oneway=yes` are treated as **two-way**, and
    `oneway:motor_vehicle`/`oneway:vehicle` are ignored;
  - `reversible`/`alternating` ways are treated as two-way instead of being left out;
  - it excluded only `footway`, `pedestrian`, `path` and `steps`, with no access filter, so
    `cycleway`, `track`, `bridleway`, `service`, `construction`/`proposed` and private or no-car
    roads can appear in routes.

  Run `npm run download-maps` to rebuild with the current rules. When this version was prepared
  (December 2026) overpass-api.de answered HTTP 502 and the kumi.systems mirror answered with an
  XML error page, so the data could not be refreshed; nothing was edited by hand. A failed
  download leaves the existing files untouched (covered by `tests/downloadMaps.test.js`).
- **OSM itself** can be incomplete or wrongly tagged; the router follows the data as it is.
- **Basemap tiles** come from the public OpenFreeMap server. Dense areas (Seoul, Tokyo) have large
  vector tiles and can take several seconds to appear on slow connections; routes, markers and the
  area outline do not wait for them.
- **Place search** uses the public Photon instance (fair use); heavy traffic should point
  `GEOCODER_URL` at a self-hosted Photon. Search results are limited to the routing area.
- Server timings are single runs of sub-millisecond work and vary between requests.

## License

No open-source license has been chosen yet: the repository has no `LICENSE` file.

Designed and engineered by **Takshak Singhania**. Map data © OpenStreetMap contributors (ODbL);
basemap by OpenFreeMap; place search by Photon (komoot).
