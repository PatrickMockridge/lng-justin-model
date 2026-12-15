# AGENTS.md

Instructions for anyone changing this repository, human or agent. Read the specifications below
before editing the areas they cover.

## Specifications

These files are normative. If code and a specification disagree, either the code is wrong or the
specification is stale; resolve the disagreement and update both in the same change.

| Specification | Covers |
| --- | --- |
| [`docs/ui-specification.md`](docs/ui-specification.md) | Map anchoring, the commercial cargo desk, live DOM stability and the UI change gate. Read this before any change under `app/`, `tests/browser/` or browser styling. |
| [`docs/fleet-ui-contract.md`](docs/fleet-ui-contract.md) | Observable UI clauses, ownership of feed data and presentation, and the clause-to-test traceability table. |
| [`docs/commercial-model.md`](docs/commercial-model.md) | The demo commercial model: volume contracts, route-locked voyages, spot cargoes, nomination roles, versioned offers and bids, scenario branches, limits, diversion effectiveness, simulated contract results, model provenance and operator scripts. Read before changing `app/sim/`, commercial views or trade controls. |
| [`docs/canals.md`](docs/canals.md) | Suez and Panama rule snapshots, vessel limits, canal geometry and routing. Read before changing canal data, rules or routes. |
| [`docs/model.md`](docs/model.md) | The Rust valuation model, its state and assumptions. |
| [`docs/provenance.md`](docs/provenance.md) | The basis of simulated inputs, market data and bundled geography. |

The published book in `book/` explains the domain, the app and the technical design. Its
specification chapters include the files above; do not copy a rule into the book. Edit the
canonical document in `docs/`, and update the explanatory chapter only when the reason or the
explanation changes. The book is built with mdBook and served at `/book` beside the app.

## UI non-negotiables

- Map markers are positioned by the map library. Never style the marker root's `position`,
  insets, `transform` or transition. Put visual content in a child and test rendered map pixels
  through zoom, pan and resize.
- The trading information is the product. A change must not hide available cargo economics behind
  an operations screen. The cargo market, inspector and ship page share one quote-validation path.
- Never display a price or amount for locked, missing, expired, superseded, withdrawn, ineligible or stale data. Bid amounts are shown only for a current, eligible bid while the connection is live.
- Never invent bids, asks, orders, execution, profit or an option premium. Name supplied values for what they are: indicative reference observations are not firm bids.
- Never draw an accept or execute control on an indicative number. Trade controls act only on versioned authoritative instruments through feed commands; the page never calculates or supplies a price.
- An agreement, commitment or contract appears only when a snapshot records it. Submission produces an instruction status. A diversion changes the ship only when effective.
- Advisory model output is conditional on complete assumptions and stays outside the commercial authority; model failure never gates a trade.
- A feed tick must not replace live panels wholesale or reset open disclosures, focus, selection
  or scroll. Editable controls keep drafts and focus.
- A reported visual or interaction defect is fixed with a regression test that fails without the
  fix. Data-attribute checks are not evidence of rendered map position.

## Verification

Run the gate appropriate to the change. A UI change is not complete until this passes:

```sh
npm ci
npx playwright install --with-deps chromium
npm run verify:ui
```

`verify:ui` runs the contract check, Node tests, the app and book builds, the generated-book
link check and the Playwright suite. It requires `mdbook` on the path
(`cargo install mdbook --locked`); `./scripts/build-app.sh` still builds the app alone for map
work.

Also run the relevant checks when touching these areas:

- Contract, traceability or commercial rules: `npm run check:state`, `tests/commercial.test.mjs` and `tests/contracts.test.mjs`.
- Route or canal geometry: `node tools/routes/route_geometry.mjs` and `npm run test:unit`.
- Rust core or bindings: `cargo test --workspace` and the Python binding tests.
- Python analysis: `python -m unittest discover -s bindings/python/tests -v`.

Add a clause and test evidence to `docs/fleet-ui-contract.md` whenever observable UI behaviour
changes. Do not delete or weaken a failing test to make a change pass.

## Working rules

- Keep changes on the current branch unless the user asks for a branch.
- Do not commit or push unless the user asks.
- If committing, use `patrickmockridge <patrickmockridge@gmail.com>`.
- The repository is public and licensed AGPL-3.0-only.
- Vessel, cargo, market and route feeds are simulated. Do not add production feed integrations
  unless asked.
- Do not change route geometry, canal rules or the Rust core for a UI-only change.
