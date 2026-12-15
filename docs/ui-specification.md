# UI specification

This document is normative for the browser application in `app/`. It states the engineering
requirements behind the observable rules in [`fleet-ui-contract.md`](fleet-ui-contract.md).
Where a clause in the contract gives an observable rule, that clause and its traced test are the
acceptance evidence.

Geographic accuracy, the cargo-trading workspace and stable live UI are release-blocking
foundations. They are not visual polish and are not deferred until after a feature is otherwise
working.

## Failure record

The 2026-12-15 UI change failed these requirements in three ways:

- A stylesheet rule on the MapLibre marker element overrode the library's `position: absolute`.
  Markers stayed in normal document flow, so MapLibre's projected screen translation was applied
  from the wrong origin. Ships appeared over the wrong places, including Antarctica, and did not
  hold their positions through zoom. A sample of simulated positions found 0 of 208 positions in
  map land polygons; the route and simulation data were not the cause.
- The default view hid all cargo prices and put a cargo's terms below operational detail on a
  separate ship page. The screen was a fleet tracker, not a cargo-trading workspace.
- Each feed tick replaced the ship panel with new markup, closing disclosures and losing focus.

The existing tests checked marker attribute values and marker counts. They never checked rendered
map position, so the map passed while being visibly wrong. This specification exists so that these
requirements have explicit gates rather than relying on what the current implementation happens
to make easy to test.

## G-1 · Geographic placement is a correctness requirement

1. The map library owns the position and projected transform of every map marker. Application CSS
   MUST NOT declare `position`, inset, `transform`, or a transition on a marker root controlled by
   MapLibre. Application content MUST live in a child element when it needs positioned or animated
   styling.
2. A vessel marker's rendered centre MUST equal the map's projected screen point for its supplied
   longitude and latitude. It MUST remain there after zoom in, zoom out, pan, container resize and
   feed updates.
3. A marker MUST NOT participate in normal document flow. The presence of other markers MUST NOT
   move it.
4. A selected marker MUST be raised above unselected markers without changing its geographic
   anchor.
5. Route fitting MUST unwrap longitudes around the selected vessel. A route crossing the
   antimeridian MUST fit its actual span, not a near-global extent assembled from coordinates on
   both sides of the date line.
6. Track, route and position coordinates MUST come from the accepted snapshot. The page MUST NOT
   interpolate or advance a vessel between snapshots.
7. Simulated positions and drawn sea legs MUST be validated against the same land geometry the
   map draws. A marker that visually appears on land is a defect to investigate in both projection
   and route geometry; neither source is assumed correct because the other looks plausible.

A map-placement change is not accepted on source reading, a data-attribute assertion or a manual
look alone. It MUST have a browser test that checks rendered position through the map interactions
in G-1.2 and uses at least two markers so a document-flow offset cannot cancel out.

## G-2 · The trading workspace is the first-class screen

1. The default screen MUST expose the commercial decision before operational detail: available
   cargo opportunities, indicative price, indicative cargo value, diversion value where supplied,
   quote validity and diversion deadline.
2. The cargo market MUST support selecting an opportunity without losing the list. Selection MUST
   fit and highlight its route and alternatives and open the commercial inspector.
3. A dedicated ship page MUST remain available and MUST place cargo and commercial terms before
   position, voyage and canal detail.
4. Every view MUST use the same availability and quote-validation rules. A current amount appears
   only under the conditions in CARGO-1 to CARGO-4 of the contract. A missing or expired quote keeps
   its reason and never falls back to an older amount.
5. A stale connection MUST mark commercial content as last known and withhold every price and
   amount. No commercial section may retain present-tense availability language for stale data.
6. Quote and diversion-window remaining times MUST be derived from snapshot simulation time, not
   the browser clock.
7. The feed supplies one indicative quote per cargo. The UI MUST NOT invent bids, asks, orders,
   fills, counterparties, positions, profit or an option premium. Supplied values MUST be named for
   what they are: indicative price, indicative cargo value and diversion value.
8. Controls for an execution workflow require an explicit instrument and order model in the feed
   and a contract update. They MUST NOT be drawn as inert or simulated trading actions.

## G-3 · Live updates preserve the user's UI state

1. Receiving a snapshot MUST NOT replace the cargo board, inspector or ship panel wholesale.
   Updates MUST patch existing keyed elements and change only values that changed.
2. Open disclosures, keyboard focus, text selection, scroll position and selected opportunity MUST
   survive an update that leaves the selected entity present.
3. A change of vessel or cargo identity may replace that entity's detail, but unrelated controls
   and the surrounding workspace MUST remain stable.
4. Projection transforms MUST update in the same frame as the map. CSS transitions or animations
   MUST NOT be applied to marker roots, because a delayed marker is a floating marker.

## G-4 · Specification and test gate

Every UI change MUST satisfy all of the following before it is considered complete:

1. Any new or changed observable UI rule has a stable clause in
   [`fleet-ui-contract.md`](fleet-ui-contract.md), an implementation locator and a test locator.
2. A fix for a reported UI defect includes a regression test that exercises the reported
   behaviour and would fail without the fix. Replacing or relaxing an existing assertion to make a
   failure pass is not a fix unless the specification itself changes and the reason is recorded.
3. Spatial behaviour is tested in a browser against rendered geometry. Feed values in data
   attributes are input checks, not map-placement evidence.
4. The full gate passes:

   ```sh
   npm ci
   npx playwright install --with-deps chromium
   npm run verify:ui
   ```

   `verify:ui` runs the contract trace check, Node tests, static build and Playwright suite. Manual
   inspection is useful for finding defects but does not replace this gate.

5. UI changes MUST not add a second copy of a quote rule, a map projection rule or a marker
   positioning rule outside the shared modules identified in the contract.

## Boundaries

This specification covers the browser interface and its evidence. It does not define AIS
ingestion, real market or cargo feeds, navigation safety, vessel routing physics, canal rules or
the Rust valuation model. Those have their own specifications and tests in
[`canals.md`](canals.md), [`model.md`](model.md) and [`provenance.md`](provenance.md).
