# lng-justin-model

A foundation for the "Justin model": a physical-commercial model of LNG in transit,
used at two timescales. The first timescale is a cargo under way, where boil-off is a
continuing change of state and the right to redirect the ship is worth something. The
second, to be built on the same core, is a project whose long-term contracts and
capacity carry that optionality into an investment case.

This repository holds the first piece: **a voyage whose boil-off is a physical ledger and
whose cargo value is a decision made with the information available at the time**.

Live demonstration: <https://patrickmockridge.github.io/lng-justin-model/>  
Source: <https://github.com/PatrickMockridge/lng-justin-model>

It is public and licensed AGPL-3.0-only. The demonstration uses simulated prices and
voyage lengths. It is not a calibrated trading or project-finance model.

## What is in the repository

| Path | Role |
| --- | --- |
| `core/` | The Rust model: physical cargo operations, valuation and the stateful voyage session. No browser, Python or file logic. |
| `bindings/wasm/` | Browser surface. Documents in, snapshots out. No model logic. |
| `bindings/python/` | Python surface. The same core and the same documents. No model logic. |
| `app/` | The static browser demonstration: a voyage on a world map, a simulated market and the model's result. |
| `analysis/` | Python scripts that run cases through the core and report results. |
| `cases/` | Versioned simulated cases. `demo.json` is the one the browser and the sweep use. |
| `docs/model.md` | The model's definitions, assumptions and limits. |
| `docs/state-management.md` | Who owns browser state, command and concurrency rules, and their tests. |
| `docs/provenance.md` | The basis of the reference voyage inputs. |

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

### Browser demonstration

```sh
./scripts/build-app.sh
node scripts/serve-dist.mjs
```

Open <http://127.0.0.1:4173/lng-justin-model/>. The page loads a WebAssembly build of the
core in a worker and holds no valuation logic. Choose a voyage, play or step the crossing,
pause to value the cargo mid-leg, or reset and choose a new outcome. The market spread is
resolved only when the ship reaches the diversion point. The page shows flexible value
against each fixed-hub commitment, the physical ledger, and the boil-off counterfactual.
Changing a market control starts a new voyage from the loading port.

The build script assembles a clean `dist/` containing the page, WASM package and case, and
the local server exposes it at the same `/lng-justin-model/` subpath used by GitHub Pages.

Observed on the development machine with the release WASM build in headless Chromium:
first load including the origin valuation was about 1.6 seconds, starting a leg and
valuing at departure about 0.4 seconds, and a warm mid-leg valuation about 0.6 seconds.
Physics advances by one fixed tick in a few milliseconds. These are recorded timings,
not enforced thresholds.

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
`choose` and `snapshot` commands as the browser. `analysis/scenario_sweep.py` sends market
controls to the core and prints the result; it does not value anything itself.

### Tests

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

.venv/bin/python -m unittest discover -s bindings/python/tests -v

./scripts/build-app.sh
npm ci
npm run check:state
npm run test:state
npx playwright install chromium
npx playwright test
```

The state checks require every clause in `docs/state-management.md` to name an
implementation symbol and a test that exist. The Rust suite includes a regression test over
`cases/demo.json`; the Python suite checks
the same reference results through the binding; the browser suite runs from `dist/` at the
Pages subpath `/lng-justin-model/`. Pull requests run the Rust, Python and browser jobs.
Pushes to `main` deploy the tested `dist/` artifact through GitHub Pages.

## The boundary

- **Operations** turn a cargo state and operating settings into the next state and a
  physical ledger. They know no prices.
- **Voyage** owns time, position, permitted choices and information. It advances in fixed
  ticks and stops at decisions.
- **Valuation** chooses among operations against a market description. It does not
  calculate vapour, heat or composition.
- **Bindings** transfer documents, commands and snapshots. They contain no business logic.
- **The SPA** draws the map, renders snapshots and sends choices. It does not decide
  feasibility, cost or value, and it does not assemble the market.
- **Simulated market data** is outside the value calculation. A future live feed will
  produce the same kind of market description; the core will not know which source
  supplied it.

## Current limits

See [`docs/model.md`](docs/model.md). In short: four components; Peng-Robinson through
Azoth; a saturated liquid tank with no vapour heel or pressure dynamics; a black-box
reliquefier; one fixed interval length per leg; one reveal in the demonstration; and an
explicit scenario market that is not checked for arbitrage. Contracts, CAPEX, third-party
volume and live data are deliberately later work.

## Licence

AGPL-3.0-only. The pinned Azoth revision is AGPL-3.0-or-later; version 3 of the licence is
the one combined here. Land outlines in the demonstration are derived from Natural Earth
1:110m land, which is public domain.
