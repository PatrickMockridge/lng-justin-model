# lng-justin-model

A foundation for the "Justin model": a physical-commercial model of LNG in transit,
used at two timescales. The first timescale is a cargo under way, where boil-off is a
continuing change of state and the right to redirect the ship is worth something. The
second, to be built on the same core, is a project whose long-term contracts and
capacity carry that optionality into an investment case.

This repository holds the first piece: **a voyage whose boil-off is a physical ledger and
whose cargo value is a decision made with the information available at the time**.

It also contains the map-first LNG cargo workspace: a world map of carriers, a cargo market
board, a selected-cargo inspector, a page for every ship, and cargo pricing and optionality on
cargo that is available and not already locked. Its vessel feed, cargo records, market quotes
and sea routes are simulated. The fleet page does not load the Rust core in this iteration.

Live demonstration: <https://patrickmockridge.github.io/lng-justin-model/>  
Source: <https://github.com/PatrickMockridge/lng-justin-model>

It is public and licensed AGPL-3.0-only. The demonstration uses simulated positions, cargo
records and prices. Its routes are for display and are not for navigation. It is not a calibrated
trading or project-finance model.

## What is in the repository

| Path | Role |
| --- | --- |
| `core/` | The Rust model: physical cargo operations, valuation and the stateful voyage session. No browser, Python or file logic. |
| `bindings/wasm/` | Browser binding for the core (not loaded by the fleet page). Documents in, snapshots out. No model logic. |
| `bindings/python/` | Python surface. The same core and the same documents. No model logic. |
| `app/` | The cargo and fleet workspace: a world map, cargo board, inspector, ship pages, simulated feed and land-avoiding routes. |
| `analysis/` | Python scripts that run cases through the core and report results. |
| `cases/` | Versioned simulated cases. `demo.json` is used by the core regression tests and the sweep. |
| `tools/routes/` | The sea and canal network, route generator and geometry validator. |
| `docs/model.md` | The model's definitions, assumptions and limits. |
| `docs/fleet-ui-contract.md` | Who owns fleet UI state, cargo display rules, route constraints and their tests. |
| `docs/ui-specification.md` | Map anchoring, cargo-workspace, live-DOM and UI verification requirements. |
| `AGENTS.md` | Entry point for contributors and agents: required specifications, non-negotiables and verification. |
| `docs/canals.md` | The Suez and Panama model, rule snapshots, ship limits and geometry constraints. |
| `docs/provenance.md` | The basis of the reference voyage inputs and bundled geography. |

Physics and chemistry come from [Azoth](https://github.com/PatrickMockridge/Azoth),
pinned to one revision. The core does not copy correlations from it.

## The model in brief

A cargo is a set of component moles at a saturated liquid state. Advancing it through a
voyage produces a new state and a ledger: what remains, what became vapour, what was
burned, reliquefied or vented, and the heat and work involved. Azoth supplies the
equilibrium and property calculations; the core composes them into the ship and voyage
operation.

The voyage session owns the cargo, clock, position, decisions and what is known. Time
advances in fixed model ticks, so pausing, changing speed or splitting an advance does not
change the physics. At a decision point the ship stops and waits for an action. The market
path that will be revealed is kept apart from the belief the operator currently holds: a
reveal changes the belief and never regenerates the past.

Value is the best result obtainable from the actions available, using only what is known
when each decision is made. At a node the operator sees that node's prices. An action's
next market state is uncertain; the action is chosen before that state resolves. A
position part-way through a leg can also be valued: the committed leg is completed and the
choices that remain are optimised from its arrival.

Boil-off has no separate price. Its cost is the change it makes to the best achievable
cargo value. The session reports a counterfactual: restore the departure cargo and value
both cargoes under the same information and remaining choices. The difference is a
replacement-value measure, not an additive cost forecast. Option value is reported as the
full value minus the best value obtainable when committed to a single hub.

These definitions are what the project timescale will later compose. Contracts will
restrict actions and attach cash consequences; a project will value many cargoes sharing
capacity. They do not need a second account of the physics or of value.

## Run the demonstration

### Rust core

```sh
cargo test
```

The tests cover the material and energy ledger, reliquefaction, destination flexibility,
the ban on using a price revealed after a decision, fixed-tick advance invariance, the
independence of a decision from the hidden branch before it is revealed, and the boil-off
counterfactual.

### Fleet map

```sh
npm ci
./scripts/build-app.sh
node scripts/serve-dist.mjs
```

Open <http://127.0.0.1:4173/lng-justin-model/>. The map shows a simulated fleet of 26 LNG
carriers moving along validated sea routes, including Suez and Panama transits. Vessel markers
are anchored to the map projection through zoom, pan and resize.

The default **Cargo market** tab lists available cargos with their indicative unit price,
indicative cargo value, diversion value, quote time remaining and diversion deadline. Selecting
a cargo keeps the board in place, highlights and fits its route, and opens the commercial
inspector with the same terms shown on the ship page. The **Fleet** tab filters vessels by name,
navigation status and cargo state. Selecting a ship opens its own link, `#/ships/<id>`, with its
cargo terms, position, track, projected route and canal access. A ship that does not fit a
canal's length, beam, draft or air draught is routed around it; the page shows the failed limit
and the dated rule snapshot.

Cargo that is available and not locked shows synthetic indicative pricing and, while its
diversion window is open, diversion value and alternative destinations. Locked cargo and ships
without cargo show no economics. No current quote or amount is displayed when the feed is not
live. The feed supplies one indicative quote per cargo; bids, asks, orders and execution are not
modelled. The simulation is labelled throughout. The page loads no remote map tiles: land
geometry, routes and the MapLibre browser build are served from the site.

Routes come from a committed sea network generated on a navigable-water grid and checked
against the same Natural Earth land polygons the map draws. Regenerate the data only when
`tools/routes/network.json` changes:

```sh
.venv/bin/pip install -r tools/routes/requirements.txt
.venv/bin/python tools/routes/build_canals.py
.venv/bin/python tools/routes/generate_routes.py
node tools/routes/route_geometry.mjs
```

`tools/routes/canals_source.json` holds the rule snapshots and channel geometry. `build_canals.py`
produces the committed corridors and sea barriers in `app/data/canals.json`.

The build script assembles a clean static `dist/` and the local server exposes it at the
same `/lng-justin-model/` subpath used by GitHub Pages.

### Python

```sh
python3 -m venv .venv
.venv/bin/pip install maturin
cd bindings/python
env -u CONDA_PREFIX VIRTUAL_ENV=../../.venv ../../.venv/bin/maturin develop --release
cd ../..
.venv/bin/python analysis/scenario_sweep.py
```

The Python package exposes the same one-shot `evaluate`, `decide` and
`marginal_bog_value` operations and a `VoyageSession` with the same `value`, `advance`,
`choose` and `snapshot` commands as the WASM binding. `analysis/scenario_sweep.py` sends market
controls to the core and prints the result; it does not value anything itself.

### Tests

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

.venv/bin/python -m unittest discover -s bindings/python/tests -v

npm ci
npx playwright install --with-deps chromium
npm run verify:ui
```

`verify:ui` is the mandatory browser gate described in
[`docs/ui-specification.md`](docs/ui-specification.md): contract traceability, Node tests, static
build and Playwright. The contract check requires every clause in `docs/fleet-ui-contract.md` to
name an implementation symbol and a test that exist. Unit tests cover cargo eligibility, snapshot replacement, simulator movement, canal rule
boundaries, canal route choice and every committed route's clearance from land and canal barriers. The Rust
suite includes a regression test over `cases/demo.json`; the Python suite checks the same
reference results through the binding; the browser suite runs from `dist/` at the Pages subpath
`/lng-justin-model/`. Pull requests run the Rust, Python and browser jobs. Pushes to `main`
deploy the tested `dist/` artifact through GitHub Pages.

## The boundary

- **Operations** turn a cargo state and operating settings into the next state and a
  physical ledger. They know no prices.
- **Voyage** owns time, position, permitted choices and information. It advances in fixed
  ticks and stops at decisions.
- **Valuation** chooses among operations against a market description. It does not
  calculate vapour, heat or composition.
- **Bindings** transfer documents, commands and snapshots. They contain no business logic.
- **The cargo and fleet workspace** draws the map and renders complete fleet snapshots. It does
  not move a ship, cut a route, infer cargo or calculate a price. Its simulated feed follows the
  same snapshot contract a live adapter would implement.
- **The simulated feed and quotes** stand outside the Rust value calculation in this
  iteration. A later quote service can feed the same interface; the boundary between the
  page and the source does not change.
- **Simulated market data** is outside the core value calculation. A future live feed will
  produce the same kind of market description; the core will not know which source
  supplied it.

## Current limits

See [`docs/model.md`](docs/model.md). In short: four components; Peng-Robinson through
Azoth; a saturated liquid tank with no vapour heel or pressure dynamics; a black-box
reliquefier; one fixed interval length per leg; one reveal in the demonstration; and an
explicit scenario market that is not checked for arbitrage. The fleet map, positions, cargo
records, quotes and routes are simulated; no real AIS, cargo, contract or market feed is
connected. Sea legs avoid land and registered canal barriers; canal transits follow committed
channels and are checked against Suez and Panama dimension rules as of the recorded rule snapshot.
Booking, queues, tolls, weather, currents and navigation safety are not modelled. Contracts, CAPEX, third-party volume and live data are deliberately later work.

## Licence

AGPL-3.0-only. The pinned Azoth revision is AGPL-3.0-or-later; version 3 of the licence is
the one combined here. Land outlines in the demonstration are derived from Natural Earth
1:110m land, which is public domain.
