# lng-justin-model

A foundation for the "Justin model": a physical-commercial model of LNG in transit,
used at two timescales. The first timescale is a cargo under way, where boil-off is a
continuing change of state and the right to redirect the ship is worth something. The
second, to be built on the same core, is a project whose long-term contracts and
capacity carry that optionality into an investment case.

This repository holds the first piece: **a voyage whose boil-off is a physical ledger and
whose cargo value is a decision made with the information available at the time**.

It also contains the map-first simulated physical cargo desk: a world map of carriers, a work
queue ordered by simulation deadline, a cargo market and workspace with firm versioned bids and
clearly labelled reference observations, a review-and-act sheet, a trade book of agreements,
contracts, obligations and cargo commitments, a commercial history and audit view, and an
advisory valuation worker that calls the Rust core. Its vessel feed, cargo records, firm bids,
diversion terms, quotes, instructions, agreements, contracts and sea routes are simulated. The
commercial authority never runs the Rust core; only the separate advisory valuation worker does.

Live demonstration: <https://patrickmockridge.github.io/lng-justin-model/>  
Manual and technical guide: <https://patrickmockridge.github.io/lng-justin-model/book/>  
Source: <https://github.com/PatrickMockridge/lng-justin-model>

It is public and licensed AGPL-3.0-only. The demonstration uses simulated positions, cargo
records and prices. Its routes are for display and are not for navigation. It is not a calibrated
trading or project-finance model.

## What is in the repository

| Path | Role |
| --- | --- |
| `core/` | The Rust model: physical cargo operations, valuation and the stateful voyage session. No browser, Python or file logic. |
| `bindings/wasm/` | Browser binding for the core, loaded only by the advisory valuation worker. Documents in, snapshots out. No model logic. |
| `bindings/python/` | Python surface. The same core and the same documents. No model logic. |
| `app/` | The cargo desk and fleet workspace: map, work queue, cargo workspace, review sheet, trade book, deterministic commercial authority, simulated feed, advisory valuation worker and land-avoiding routes. |
| `analysis/` | Python scripts that run cases through the core and report results. |
| `cases/` | Versioned simulated cases. `demo.json` is used by the core regression tests and the sweep. |
| `tools/routes/` | The sea and canal network, route generator and geometry validator. |
| `docs/model.md` | The model's definitions, assumptions and limits. |
| `docs/fleet-ui-contract.md` | Who owns fleet UI state, cargo display rules, commercial clauses, route constraints and their tests. |
| `docs/ui-specification.md` | Map anchoring, commercial desk, live-DOM and UI verification requirements. |
| `docs/commercial-model.md` | The demo commercial contract, versioned instruments, command rules, limits, diversion effectiveness, model provenance and operator scripts. |
| `AGENTS.md` | Entry point for contributors and agents: required specifications, non-negotiables and verification. |
| `docs/canals.md` | The Suez and Panama model, rule snapshots, ship limits and geometry constraints. |
| `docs/provenance.md` | The basis of the reference voyage inputs and bundled geography. |
| `book/` | The published guide: LNG fundamentals, an operator manual for the app and the technical reference. The normative documents above are included in its specification section and remain canonical. |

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

Open <http://127.0.0.1:4173/lng-justin-model/>. To build and read the book beside the app,
install [mdBook](https://rust-lang.github.io/mdBook/) and run `npm run build:site` instead of
`./scripts/build-app.sh`; the guide is then at
<http://127.0.0.1:4173/lng-justin-model/book/>. The app-only build does not require mdBook.
The map shows a simulated fleet of 26 LNG
carriers moving along validated sea routes, including Suez and Panama transits. Vessel markers
are anchored to the map projection through zoom, pan and resize. MapLibre's worker is served from
the same origin, geometry loading is retried and does not delay vessels, and a 2D canvas map
takes over if WebGL is unavailable or lost.

The **simulation bar** shows simulation time, feed sequence, connection state, pause/resume and
speed. Pausing freezes the simulated market and the ships together: deadlines, bid validity,
agreement timing and diversion acceptance only move when simulation time moves. The **work
queue** lists expiring firm bids, diversion deadlines, unresolved instructions and agreements
awaiting documentary confirmation, ordered by simulation deadline; selecting an item opens the
cargo in context without discarding the map selection.

The **Cargo market** tab lists available cargos with clearly labelled indicative reference
observations and firm bid state. Selecting a cargo keeps the board in place, highlights and
fits its route, and opens the cargo workspace. The workspace separates the feed's market facts
from advisory model output: firm versioned bids with buyer, destination, price unit and basis,
quantity basis, delivery terms, conditions, total contract value, validity and status; diversion
rights with eligible destinations, charges, deadlines and operational acceptance; and an
advisory valuation section with a versioned assumption set, provenance, range, marginal
boil-off value and break-even view. **Review sale…** and **Review diversion…** open a review
sheet showing the exact instrument version, authoritative terms, limits and what submission
does. Submission produces an instruction status, not a success message; agreement, commitment
and documentary confirmation appear only when snapshots record them. Expired, withdrawn and
superseded instruments remain in history without amounts.

The **Position** tab is the trading-house book. It separates three instruments by structure and
wording: **volume contracts** fix energy over a period with explicit origin and destination
clauses and a named chooser; **route-locked voyages** fix a vessel and `A → B`, so their cargo must
load at A and discharge at B; **spot cargoes** fix a named cargo, origin and energy, with the
destination chosen through the firm-bid flow. Counterparty offers can be accepted from the
position, and the cargo workspace shows source, movement and delivery nominations separately
from market bids. One cargo can serve all three roles at once. Flexible choices never move a ship;
a physically true destination comes first, and only an effective diversion changes a route.
Deterministic scenario tracks change prices, demand and terminal acceptance at simulation
checkpoints. The player can branch from a checkpoint into another future; the worker verifies the
prefix before replaying each branch and compares obligation cover, flexibility, blocks and a
bounded simulated contract ledger.

The **Trade book** tab shows risk limits over reservations and commitments, cargo commitment
states, agreements, signed and confirmed contracts grouped by kind, and the commercial audit
trail. The
**Fleet** tab filters vessels by name, navigation status and cargo state. Selecting a ship opens
its own link, `#/ships/<id>`, with its cargo and commercial terms before position, track,
projected route and canal access. A ship that does not fit a canal's length, beam, draft or air
draught is routed around it; the page shows the failed limit and the dated rule snapshot.

Cargo that is available and not locked shows synthetic indicative pricing as a reference
observation and, while its diversion window is open, reference diversion value and alternative
destinations. Locked cargo and ships without cargo show no economics. No current quote or amount
is displayed when the feed is not live; stale connection masks amounts and blocks new actions
without rewriting bid validity or commercial state. The demo uses one explicitly labelled sale
template and simulated terminal acceptance; negotiation, rival houses, partial physical cargoes,
amendments to signed contracts, cash, margin, settlement, invoicing, tax and full accounting are
not modelled. The simulated contract ledger is a bounded scenario result, not the advisory
valuation model. All commercial definitions and the operator scripts are in
[`docs/commercial-model.md`](docs/commercial-model.md). The simulation is labelled throughout.
The page loads no remote map tiles: land geometry, routes, the MapLibre browser build and the
compiled core WASM are served from the site.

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

The build script assembles a clean static `dist/`, compiles the WASM binding into `dist/wasm`
for the advisory valuation worker, and the local server exposes it at the same
`/lng-justin-model/` subpath used by GitHub Pages.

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
name an implementation symbol and a test that exist. Unit tests cover cargo eligibility, snapshot
replacement, simulator movement, canal rule boundaries, canal route choice, every committed
route's clearance from land and canal barriers, authority determinism and replay, idempotency,
reservations, commitments, risk limits, bid validity, buyer independence, diversion
effectiveness, diversion refusal, advisory case building and missing-assumption handling. The
Rust suite includes a regression test over `cases/demo.json`; the Python suite checks the same
reference results through the binding; the browser suite runs from `dist/` at the Pages subpath
`/lng-justin-model/` and includes scripted-feed and real-feed tests for the commercial desk,
lost acknowledgements, stale masking, work queue, diversion refusal and acceptance, and model
failure. Pull requests run the Rust, Python and browser jobs. Pushes to `main` deploy the tested
`dist/` artifact through GitHub Pages.

## The boundary

- **Operations** turn a cargo state and operating settings into the next state and a
  physical ledger. They know no prices.
- **Voyage** owns time, position, permitted choices and information. It advances in fixed
  ticks and stops at decisions.
- **Valuation** chooses among operations against a market description. It does not
  calculate vapour, heat or composition.
- **Bindings** transfer documents, commands and snapshots. They contain no business logic.
- **The cargo desk and fleet workspace** draws the map and renders complete fleet snapshots. It
  does not move a ship, cut a route, infer cargo or calculate a price. Its simulated feed
  follows the same snapshot contract a live adapter would implement. The deterministic
  commercial authority in the simulation worker owns bids, instructions, reservations,
  agreements, contracts and limits; only an effective diversion asks the physical engine to
  change course.
- **The simulated feed, quotes and firm bids** stand outside the Rust value calculation. The
  advisory valuation worker calls the core only from the accepted snapshot's physical state,
  feed diversion terms and a versioned assumption set; it never writes a bid, limit, route or
  instruction, and the simulated buyers never read the desk model. A later live feed can
  supply the same interface; the boundary between the page and the source does not change.
- **Simulated market data** is outside the core value calculation. A future live feed will
  produce the same kind of market description; the core will not know which source
  supplied it.

## Current limits

See [`docs/model.md`](docs/model.md) and [`docs/commercial-model.md`](docs/commercial-model.md).
In short: four components; Peng-Robinson through Azoth; a saturated liquid tank with no vapour
heel or pressure dynamics; a black-box reliquefier; one fixed interval length per leg; one reveal
in the demonstration; and an explicit scenario market that is not checked for arbitrage. The
fleet map, positions, cargo records, quotes, firm bids, diversion terms, instructions,
agreements, contracts and routes are simulated; no real AIS, cargo, contract or market feed is
connected. Sea legs avoid land and registered canal barriers; canal transits follow committed
channels and are checked against Suez and Panama dimension rules as of the recorded rule snapshot.
Booking, queues, tolls, weather, currents and navigation safety are not modelled. The commercial
demo has one labelled sale template, no payment/credit/cash model and simulated terminal
acceptance; buyer-side offers, partial cargoes, counteroffers, amendments, derivatives, margin,
settlement, invoicing and P&L are deliberately later work, as are CAPEX, third-party volume and
live data.

## Licence

AGPL-3.0-only. The pinned Azoth revision is AGPL-3.0-or-later; version 3 of the licence is
the one combined here. Land outlines in the demonstration are derived from Natural Earth
1:110m land, which is public domain.
