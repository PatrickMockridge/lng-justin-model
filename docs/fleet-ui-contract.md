# Fleet UI contract

The fleet page renders what a feed supplies. Vessel positions, navigation status, routes, tracks,
cargo state and calculated amounts all come from complete fleet snapshots. The page owns selection,
filters and presentation, and never derives a voyage fact, a route or a price.

This document is normative. It is read with
[`ui-specification.md`](ui-specification.md), which states the map-placement, trading-workspace,
live-DOM and change-gate requirements behind these clauses. Each stable clause ID here names
observable behaviour and a test that enforces it. The implementation is plain browser modules:
one page state in `app/app.js`, pure decisions in `app/model/`, and a replaceable feed adapter in
`app/feed/`.

## Authority

### OWN-1 · The feed owns fleet facts

A vessel's position, heading, speed, navigation status, destination, ETA, route, track and cargo
reference MUST come from the latest accepted snapshot. The page MUST NOT infer cargo from vessel
type or draught, advance a position between snapshots, or invent a cargo record for an empty hold.

### OWN-2 · The page owns presentation

Selection, filters, labels, formatting, countdowns and which sections are visible are page
concerns. They MUST NOT change a feed value. A calculated amount is displayed only as supplied by
the feed; it is never assembled from market inputs or contract fields in the page.

## Snapshots and connection

### SNAP-1 · A snapshot replaces the fleet whole

A newer snapshot MUST replace the previous snapshot completely. An older sequence MUST be ignored,
and a repeated sequence MAY update connection state but MUST NOT merge vessel or cargo records.

### SNAP-2 · Freshness is separate from fleet time

Connection state is supplied by the feed adapter. The page MUST NOT infer it from timestamps in a
snapshot. When the connection is not live, the last fleet remains visible as last-known and
economics are withheld.

## Cargo and pricing

Cargo has one commercial state: available or locked. A vessel without a cargo reference has no
cargo. Optionality and pricing are separate properties of available cargo.

| Condition | Price | Optionality |
| --- | --- | --- |
| No cargo | Absent | Absent |
| Locked | Absent | Absent |
| Available, diversion window open, current quote | Present | Present |
| Available, diversion window closed, current quote | Present | Absent, with closed explanation |
| Available, no current quote | Absent, with reason | May retain route terms without amounts |

### CARGO-1 · Only an available cargo with a current quote is priced

A price MUST be absent unless the connection is live, cargo state is available, a quote names that
cargo identity and revision, and the snapshot's simulation time is within the quote's validity
interval. Expiry is exclusive: the instant of expiry is not current.

### CARGO-2 · Locked and empty cargo never show economics

Locked cargo and vessels without cargo MUST show no price, option value or optional destination
value, even when a contradictory record carries a quote or optionality.

### CARGO-3 · Optionality closes independently of availability

Optionality MUST be present only while cargo is available and its diversion window is open.
Closing the window removes optionality and its amounts but leaves a current price on the cargo.

### CARGO-4 · A missing quote does not hide route terms

When cargo is available and its window is open but no current quote exists, optional destinations
MAY show their supplied route geometry, but no value or delta is displayed. The absent price has
its own explanation and is not described as locked.

## Time and geometry

### TIME-1 · Simulation time is the only voyage clock

ETAs, elapsed time, optionality countdowns, canal transit and quote validity MUST use the
simulation time and supplied path timing in the snapshot. The browser clock is used only to
describe how long ago a message arrived.

### ROUTE-1 · Geometry is drawn as supplied

Track, projected route and optional route lines MUST be drawn from coordinates supplied by the
feed. The page MUST NOT connect two ports with a straight fallback line. Committed sea legs MUST
avoid the Natural Earth land polygons and canal barriers the map draws. A registered canal transit
may cross land only on that canal's committed channel inside its registered corridor. Canal
channels and labels are drawn beneath routes.

### CANAL-1 · Canal decisions and limits come from the feed

Vessel dimensions, the selected rule snapshot, eligibility, lane, failed checks, chosen canal
transit and rejected canal candidates MUST be supplied in the snapshot. The page MUST NOT evaluate
canal rules or select a route. A ship that is not eligible MUST NOT have a route through that
canal, and the page MUST identify the limiting check and rule date supplied with it.

### MAP-1 · Vessel markers stay on their map positions

A vessel marker MUST be positioned by the map projection and MUST remain on the same geographic
point through zoom, pan and container resize. Application layout MUST NOT put a marker in normal
document flow or apply a transition to its projected transform. The selected marker MUST stack
above unselected markers.

### MAP-2 · Antimeridian routes fit their true span

Route fitting MUST unwrap longitudes around the selected vessel before taking bounds. A route
across the date line MUST fit its actual east-west span and MUST NOT be expanded into a
near-global bounds by coordinates on opposite sides of the antimeridian.

### TRADE-1 · Trading views use one validated commercial state

The cargo market, selected-cargo inspector and ship page MUST share the same availability and
quote validation. The market and inspector MUST show supplied indicative prices, cargo values and
diversion values only under the conditions in CARGO-1 to CARGO-4, and MUST show quote and
diversion-window time remaining from simulation time. They MUST NOT invent bids, asks, orders,
fills, counterparties, profit or an option premium that the feed does not supply.

### STATE-1 · A feed update preserves live UI state

Receiving a snapshot MUST NOT replace the ship panel, cargo board or inspector wholesale. Open
disclosures, keyboard focus, selection, text selection and scroll position MUST survive an update
that leaves the selected entity in the fleet. Changing vessel or cargo identity may replace that
entity's detail.

## Navigation and failure

### NAV-1 · Only the ship identity is in the URL

A ship page's URL identifies the vessel. Reload MAY reopen that vessel from a new feed snapshot.
Filters, map view, connection state and all economics MUST NOT be restored from the URL, browser
storage, history or another tab.

### ERR-1 · A missing vessel is an explicit state

A ship link that names a vessel absent from the accepted snapshot MUST show a not-found state,
not the previous vessel and not a straight-line route.

## What this does not cover

AIS ingestion, provider terms, real cargo or market feeds, the Rust valuation model, position
interpolation, navigation safety, visual design polish and broader accessibility are outside this
contract. The simulation and its synthetic quotes implement the same feed interface as a later
source.

## Traceability

Clause headings and this table must name the same set. The checker in
`scripts/check-state-spec.mjs` requires every implementation symbol and test name below to exist.

| Clause | Implementation | Test |
| --- | --- | --- |
| OWN-1 | `app/model/view.js#fleetView` | `tests/view.test.mjs#a cargo record is never invented for an empty hold` |
| OWN-2 | `app/model/view.js#shipView` | `tests/view.test.mjs#a locked cargo never shows a price or optionality` |
| SNAP-1 | `app/model/feed.js#acceptFeedUpdate` | `tests/view.test.mjs#an older snapshot is ignored and a repeated one only changes connection` |
| SNAP-2 | `app/model/view.js#quoteStatus` | `tests/view.test.mjs#a stale connection removes economics and optionality` |
| CARGO-1 | `app/model/view.js#quoteStatus` | `tests/view.test.mjs#a quote must match cargo identity and revision and remain valid` |
| CARGO-2 | `app/model/view.js#buildCargoView` | `tests/view.test.mjs#a locked cargo never shows a price or optionality` |
| CARGO-3 | `app/model/view.js#optionalityStatus` | `tests/view.test.mjs#optionality can close while available cargo keeps its current price` |
| CARGO-4 | `app/model/view.js#buildCargoView` | `tests/view.test.mjs#a missing quote leaves optional destinations without money` |
| TIME-1 | `app/model/view.js#quoteStatus` | `tests/browser/fleet.spec.js#a stale connection marks last-known positions and removes economics`, `tests/routing.test.mjs#canal transit time moves a position through the channel and exceeds distance-over-speed` |
| ROUTE-1 | `app/map/geometry.js#lineFeature` | `tests/routes.test.mjs#every committed sea leg avoids the land drawn by the map`, `tests/routes.test.mjs#sea legs stay out of the registered canal barriers`, `tests/routes.test.mjs#a sea edge cannot use a canal channel as an ordinary shortcut`, `tests/routes.test.mjs#registered canal centerlines use their gates and cross land only inside their corridor`, `tests/routes.test.mjs#an absent route produces no straight-line feature`, `tests/browser/fleet.spec.js#the ship page supplies route geometry without a straight-line fallback` |
| CANAL-1 | `app/sim/canals.js#evaluateCanalAccess` | `tests/canals.test.mjs#Panama accepts Neopanamax dimensions and rejects an over-beam Q-Max-like ship`, `tests/routing.test.mjs#a Q-Max-like ship cannot use Panama and is routed without it`, `tests/browser/fleet.spec.js#canal access shows the limiting dimension and the chosen route` |
| MAP-1 | `app/map/fleet-map.js#getShipMarker` | `tests/browser/fleet.spec.js#ship markers stay pinned through zoom, pan and viewport resize` |
| MAP-2 | `app/map/geometry.js#unwrapLongitude` | `tests/routes.test.mjs#a route across the antimeridian fits its true span around the vessel`, `tests/browser/fleet.spec.js#a trans-Pacific route fits its true span rather than the whole world` |
| TRADE-1 | `app/model/view.js#cargoBoardView` | `tests/browser/fleet.spec.js#cargo market shows validated opportunities and selects one without leaving the board`, `tests/browser/fleet.spec.js#an expired quote removes amounts from the board and open inspector`, `tests/browser/fleet.spec.js#a stale feed masks board and inspector amounts as last known` |
| STATE-1 | `app/components/morph.js#morphHtml` | `tests/browser/fleet.spec.js#a snapshot tick keeps an open disclosure and keyboard focus stable` |
| NAV-1 | `app/app.js#routeFromLocation` | `tests/browser/fleet.spec.js#fleet updates without reload and ship links survive reload` |
| ERR-1 | `app/model/view.js#shipView` | `tests/browser/fleet.spec.js#an unknown ship link has an explicit not-found state` |
