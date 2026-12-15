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

### MAP-3 · Map startup is resilient and has a canvas fallback

The map MUST load MapLibre's worker from the same origin, not a blob URL, and MUST NOT block
vessel markers, routes or map controls on land and canal geometry arriving. Geometry requests MUST
be retried on failure. If WebGL is unavailable, MapLibre fails to start or load its style, or the
WebGL context is lost, the map MUST switch to an equivalent 2D canvas renderer that draws land and
canals, projects routes and ports, keeps vessel markers that can still be selected, and provides
zoom controls.

### TRADE-1 · Trading views use one validated commercial state

The cargo market, selected-cargo inspector and ship page MUST share the same availability and
quote validation. The market and inspector MUST show supplied indicative reference observations,
cargo values and diversion values only under the conditions in CARGO-1 to CARGO-4, and MUST show
quote and diversion-window time remaining from simulation time. Firm bids MUST be shown separately
from reference observations under BID-1. They MUST NOT invent bids, asks, orders, fills,
counterparties, profit or an option premium that the feed does not supply.

### BID-1 · Firm bids are versioned observations

A firm bid record MUST carry a stable bid id, version, cargo identity and revision, buyer,
destination, price unit and basis, quantity basis, delivery terms, conditions, total contract
value as supplied by the feed, issue time and expiry. Validity MUST be derived from simulation
time and MUST distinguish current, pending, revised (superseded), withdrawn and expired. Expiry
is exclusive. Cargo eligibility (missing cargo, revision change, locked cargo, changed
destination, reservation or commitment, pending or effective diversion) is separate from
validity. A price or amount MUST be shown only for a current, eligible bid while the connection
is live. Expired, withdrawn, revised, ineligible or stale bids remain in history without amounts
and MUST NOT occupy the action area.

### CMD-1 · Instructions are idempotent and agreement is feed-recorded

The commands are `submitCargoSale` and `submitDiversion`. Each MUST carry a stable id and name an
authoritative instrument version; the page MUST NOT send a calculated price. A duplicate delivery
of the same id MUST return the original result and have one effect. Submitting MUST produce an
instruction status, not a success message. Bid validity, eligibility and limits MUST be enforced
by the feed authority, not by page controls. An agreement or contract MUST appear only when a
snapshot records it; a rejected instruction records a visible block code and reason and releases
any reservation or held capacity.

### COMMIT-1 · Reservation and single commitment

An accepted sale instruction MUST reserve the cargo and its relevant limit capacity. A second
sale instruction for the same cargo MUST NOT also succeed. When a snapshot records agreement the
cargo becomes committed, even before documentary confirmation; confirmation records the contract
and is not a second opportunity to sell the cargo. Every cargo has at most one live commitment,
and uncommitted, reserved and committed states MUST be visible in the workspace and trade book.

### RISK-1 · Limits operate on commitments and reservations

Risk limits MUST cover uncommitted cargo energy, aggregate agreed sale value, buyer concentration
and diversion cost. Their usage MUST equal active reservations plus agreements and contracts,
never model value. A command that would exceed a limit MUST be rejected with a visible reason and
MUST leave usage unchanged.

### DIV-1 · Diversion effectiveness is separate from submission

A diversion request MUST progress through requested, awaiting operational acceptance, effective
or refused, driven by simulation time. Submission alone MUST change neither destination nor route.
Only an effective diversion appearing in a snapshot may change the vessel route and destination
through the physical engine. A refused diversion MUST change nothing and release its charge
capacity.

### STALE-1 · Stale knowledge does not rewrite commercial state

When the connection is not live, the page MUST mask live amounts and prevent new actions, while
preserving the last accepted commercial state. It MUST NOT present a bid as expired, an
instruction as rejected or an agreement as cancelled because the connection dropped.

### VAL-1 · Advisory valuation has provenance and stays outside the authority

Advisory valuation MUST come from a separate worker calling the Rust core, MUST carry model
version, inputs, assumptions and calculation time, and MUST be visibly separate from feed market
facts. Missing or invalid required assumptions MUST produce no value, not a default. The model
MUST NOT write a bid, limit, route or instruction, and model failure MUST NOT gate a trade.

### QUEUE-1 · The work queue is ordered by simulation deadline

The work queue MUST list current expiring bids, open diversion deadlines, instructions awaiting
processing or acknowledgement and agreements awaiting confirmation, ordered by simulation
deadline. Selecting an item MUST open the cargo in context without discarding the work queue or
map selection.

### AUDIT-1 · History and audit show commercial events

Bid revisions, withdrawals, expiries, instructions, rejections, reservations, agreements,
commitments, confirmations, diversions and destination changes MUST be visible with simulation
timestamps and reasons for blocks and refusals.

### CLOCK-1 · Simulation time is explicit, pausable and replayable

The commercial authority MUST run on an explicit simulation clock. Pausing MUST freeze the market
and ships together; deadlines, bid validity, agreement timing and acceptance MUST move only when
simulation time moves. The same scenario version, seed and ordered commands MUST produce identical
canonical snapshots regardless of wall-clock time or how an advance is split.

### INDEP-1 · Buyers are independent of the desk model

Simulated buyer requirements MUST be deterministic from seed, buyer terms and cargo
physical/delivery facts. They MUST NOT read the desk valuation model or its indicative reference
quote.

### STATE-1 · A feed update preserves live UI state

Receiving a snapshot MUST NOT replace the ship panel, cargo board or inspector wholesale. Open
disclosures, keyboard focus, selection, text selection and scroll position MUST survive an update
that leaves the selected entity in the fleet. Changing vessel or cargo identity may replace that
entity's detail.

### KIND-1 · Volume contracts, route-locked voyages and spot cargoes are distinct

The Position workspace MUST present three separately headed instruments. A volume contract MUST
lead with energy and period; a route-locked voyage with vessel and A → B; a spot cargo with the
named cargo, its fixed origin and energy. Kind MUST be written in words wherever a contract is
referenced and MUST NOT be carried by colour alone. The same kind name MUST travel to the trade
book and cargo workspace.

### POLICY-1 · Fixed and flexible clauses name their chooser

Every contract and offer MUST state an origin policy and a destination policy: a fixed port, or an
explicit set with `house`, `counterparty` or no chooser. The review sheet MUST read those clauses
back before acceptance. There MUST be no implicit "any port".

### NOM-1 · Nominations attach one cargo to one role of one contract

A cargo MAY serve a source, a movement and a delivery nomination at once. It MUST NOT hold two live
nominations in the same role. Contract capacity MUST be derived from counted nominations, and a
release MUST return capacity explicitly. Confirming a spot sale MUST create its spot contract and
delivery nomination together.

### LOCK-1 · A route-locked voyage fixes origin and destination

A live movement nomination on a route-locked voyage MUST admit only its named vessel, load port
and discharge port. A diversion to another destination MUST be blocked with a visible code and
reason while that nomination is live. Releasing the nomination MUST remove the block and record the
release. The cargo workspace MUST show the same block before submission.

### PLAN-1 · Contract choice never moves a ship

A nomination that selects a destination MUST require the accepted physical plan to already name
that port. Choosing within a flexible clause MUST NOT change a route. Only an effective diversion
in the existing physical authority may change a ship's destination.

### SCEN-1 · Scenario conditions change only at simulation time

Scenario events MUST carry stable ids and simulation times and MUST be applied once by the
authority. Events MAY change price indices, demand and terminal acceptance; they MUST NOT move a
ship or rewrite a route. Checkpoints and the horizon MUST come from the selected scenario track.

### BRANCH-1 · A branch is a verified replay, not a second authority

A branch MAY start only at a recorded checkpoint. The worker MUST replay the parent's commands
before the fork under the branch future, verify that the physical and commercial snapshots agree
at the fork, and only then accept the divergence. The page MUST NOT compute branch results.

### RESULT-1 · Scenario results are bounded, authoritative and separate from valuation

Obligation cover, flexibility used, contract blocks and simulated contract contribution MUST come
from contracts, nominations, delivery evidence and rejection records. Contribution MUST recognise
term and spot amounts only on physical delivery, using feed-provided contract prices, and MUST NOT
be presented as cash, margin, tax, discounting, a forecast or the advisory valuation model.
Amounts MUST be withheld while the feed is not live. A comparison MUST keep same-scenario choices
and different futures distinct.

## Navigation and failure

### NAV-1 · Only the ship identity is in the URL

A ship page's URL identifies the vessel. Reload MAY reopen that vessel from a new feed snapshot.
Filters, map view, connection state and all economics MUST NOT be restored from the URL, browser
storage, history or another tab.

### NAV-2 · The app links to its manual

The app header MUST provide a visible link to the book served at `book/` beside the app. Leaving
for the manual and returning MUST NOT leave the app in a state that requires a reload.

### ERR-1 · A missing vessel is an explicit state

A ship link that names a vessel absent from the accepted snapshot MUST show a not-found state,
not the previous vessel and not a straight-line route.

## What this does not cover

AIS ingestion, provider terms, real cargo or market feeds, the Rust valuation model, position
interpolation, navigation safety, visual design polish and broader accessibility are outside this
contract. The simulation and its synthetic quotes and firm bids implement the same feed interface
as a later source. Commercial definitions and the demo sale template are in
[`commercial-model.md`](commercial-model.md).

## Traceability

Clause headings and this table must name the same set. The checker in
`scripts/check-state-spec.mjs` requires every implementation symbol and test name below to exist.

| Clause | Implementation | Test |
| --- | --- | --- |
| OWN-1 | `app/model/view.js#fleetView` | `tests/view.test.mjs#a cargo record is never invented for an empty hold` |
| OWN-2 | `app/model/view.js#shipView` | `tests/view.test.mjs#a locked cargo never shows a price or optionality` |
| SNAP-1 | `app/model/feed.js#acceptFeedUpdate` | `tests/view.test.mjs#an older snapshot is ignored and a repeated one only changes connection` |
| SNAP-2 | `app/model/view.js#quoteStatus` | `tests/view.test.mjs#a stale connection removes economics and optionality` |
| NAV-2 | `app/index.html#manual-link` | `tests/browser/book.spec.js#the app header opens the manual and the app resumes normally after returning` |
| CARGO-1 | `app/model/view.js#quoteStatus` | `tests/view.test.mjs#a quote must match cargo identity and revision and remain valid` |
| CARGO-2 | `app/model/view.js#buildCargoView` | `tests/view.test.mjs#a locked cargo never shows a price or optionality` |
| CARGO-3 | `app/model/view.js#optionalityStatus` | `tests/view.test.mjs#optionality can close while available cargo keeps its current price` |
| CARGO-4 | `app/model/view.js#buildCargoView` | `tests/view.test.mjs#a missing quote leaves optional destinations without money` |
| TIME-1 | `app/model/view.js#quoteStatus` | `tests/browser/fleet.spec.js#a stale connection marks last-known positions and removes economics`, `tests/routing.test.mjs#canal transit time moves a position through the channel and exceeds distance-over-speed` |
| ROUTE-1 | `app/map/geometry.js#lineFeature` | `tests/routes.test.mjs#every committed sea leg avoids the land drawn by the map`, `tests/routes.test.mjs#sea legs stay out of the registered canal barriers`, `tests/routes.test.mjs#a sea edge cannot use a canal channel as an ordinary shortcut`, `tests/routes.test.mjs#registered canal centerlines use their gates and cross land only inside their corridor`, `tests/routes.test.mjs#an absent route produces no straight-line feature`, `tests/browser/fleet.spec.js#the ship page supplies route geometry without a straight-line fallback` |
| CANAL-1 | `app/sim/canals.js#evaluateCanalAccess` | `tests/canals.test.mjs#Panama accepts Neopanamax dimensions and rejects an over-beam Q-Max-like ship`, `tests/routing.test.mjs#a Q-Max-like ship cannot use Panama and is routed without it`, `tests/browser/fleet.spec.js#canal access shows the limiting dimension and the chosen route` |
| MAP-1 | `app/map/fleet-map.js#getShipMarker` | `tests/browser/fleet.spec.js#ship markers stay pinned through zoom, pan and viewport resize` |
| MAP-2 | `app/map/geometry.js#unwrapLongitude` | `tests/routes.test.mjs#a route across the antimeridian fits its true span around the vessel`, `tests/browser/fleet.spec.js#a trans-Pacific route fits its true span rather than the whole world` |
| MAP-3 | `app/map/fleet-map.js#createFleetMap`, `app/map/fallback-map.js#createFallbackMap` | `tests/browser/fleet.spec.js#the map uses its same-origin worker and renders ships before geometry resolves`, `tests/browser/fleet.spec.js#the map retries geometry that fails to load`, `tests/browser/fleet.spec.js#the map falls back to a canvas renderer when WebGL is unavailable`, `tests/browser/fleet.spec.js#a lost WebGL context switches the live map to the canvas renderer` |
| TRADE-1 | `app/model/view.js#cargoBoardView` | `tests/browser/fleet.spec.js#cargo market shows validated opportunities and selects one without leaving the board`, `tests/browser/fleet.spec.js#an expired quote removes amounts from the board and open inspector`, `tests/browser/fleet.spec.js#a stale feed masks board and inspector amounts as last known` |
| BID-1 | `app/model/commercial-view.js#bidView` | `tests/commercial.test.mjs#commercial views mask amounts and block actions when stale, expired or ineligible`, `tests/browser/commercial.spec.js#stale knowledge masks bid amounts and blocks actions without pretending the bid expired`, `tests/browser/commercial.spec.js#expired and withdrawn bids leave the action area and update an open review sheet` |
| CMD-1 | `app/sim/commands.js#processCommand` | `tests/commercial.test.mjs#duplicate delivery and a replayed instruction id have exactly one effect`, `tests/browser/commercial.spec.js#a lost acknowledgement is reconciled by snapshot and retried with the same instruction id`, `tests/browser/commercial.spec.js#sale workflow records agreement only from a snapshot and commits before confirmation` |
| COMMIT-1 | `app/model/commercial-view.js#commitmentView` | `tests/commercial.test.mjs#a sale reserves the cargo, rejects a second sale, and commits before confirmation`, `tests/commercial.test.mjs#every authority snapshot is a valid versioned snapshot with one live commitment per cargo` |
| RISK-1 | `app/model/commercial-view.js#limitsView` | `tests/commercial.test.mjs#risk limits reject proposals that exceed them using reservations and commitments only`, `tests/commercial.test.mjs#a rejected instruction reserves nothing and releases capacity for a later valid instruction` |
| DIV-1 | `app/model/commercial-view.js#diversionView` | `tests/commercial.test.mjs#a diversion submission moves nothing until operational acceptance makes it effective`, `tests/commercial.test.mjs#a refused diversion changes nothing and releases the diversion charge`, `tests/browser/commercial.spec.js#diversion submission waits for operational acceptance; refusal does nothing and acceptance moves the destination` |
| STALE-1 | `app/model/commercial-view.js#bidView` | `tests/commercial.test.mjs#commercial views mask amounts and block actions when stale, expired or ineligible`, `tests/browser/commercial.spec.js#stale knowledge masks bid amounts and blocks actions without pretending the bid expired` |
| VAL-1 | `app/model/valuation.js#buildCoreCase`, `app/model/valuation.js#summarizeValuation` | `tests/valuation.test.mjs#missing assumptions produce no value and are listed explicitly`, `tests/valuation.test.mjs#a complete assumption set builds the core case from snapshot physical state and diversion terms`, `tests/browser/commercial.spec.js#advisory valuation requires complete assumptions and its failure never blocks trading`, `tests/browser/commercial.spec.js#a scripted valuation failure is visible and does not gate the sale action` |
| QUEUE-1 | `app/model/commercial-view.js#workQueueView` | `tests/commercial.test.mjs#the work queue is ordered by simulation deadline and includes each unresolved commitment`, `tests/browser/commercial.spec.js#work queue orders deadlines, selects a cargo without losing the queue, and survives tick updates` |
| AUDIT-1 | `app/model/commercial-view.js#historyView` | `tests/commercial.test.mjs#expired, withdrawn and superseded bids are rejected with visible reasons`, `tests/browser/commercial.spec.js#diversion submission waits for operational acceptance; refusal does nothing and acceptance moves the destination` |
| CLOCK-1 | `app/sim/commercial.js#createCommercialAuthority` | `tests/commercial.test.mjs#the same seed and ordered commands produce identical snapshots and replay`, `tests/commercial.test.mjs#chunked advances match one advance and wall-clock time does not change the outcome`, `tests/browser/commercial.spec.js#real feed: pause freezes simulation time, resume advances, and a sale commits after agreement and confirmation` |
| INDEP-1 | `app/sim/buyers.js#createBuyerRequirement` | `tests/commercial.test.mjs#buyer requirements are deterministic and independent of quotes and the desk model` |
| KIND-1 | `app/components/position-lanes.js#renderPositionTab` | `tests/browser/position.spec.js#position distinguishes volume contracts, route-locked voyages and spot cargoes and accepts an offer` |
| POLICY-1 | `app/model/portfolio-view.js#policyView` | `tests/browser/position.spec.js#position distinguishes volume contracts, route-locked voyages and spot cargoes and accepts an offer`, `tests/contracts.test.mjs#a route-locked voyage fixes its vessel and both ports; volume clauses allow only their sets` |
| NOM-1 | `app/sim/contracts.js#nominationEligibility` | `tests/contracts.test.mjs#one cargo can perform source, movement and delivery contracts at once`, `tests/contracts.test.mjs#confirming a spot sale creates the spot contract and delivery nomination atomically`, `tests/contracts.test.mjs#nomination is idempotent, capacity is released explicitly, and delivery is recognised once` |
| LOCK-1 | `app/sim/contracts.js#destinationBlockedByNomination` | `tests/contracts.test.mjs#a live route-locked nomination blocks an off-route diversion until it is released`, `tests/browser/position.spec.js#one cargo serves source, route-locked movement and delivery; the route lock blocks an off-route diversion` |
| PLAN-1 | `app/sim/commands.js#nominateCargoToContract` | `tests/contracts.test.mjs#a nomination cannot use an origin or destination outside the contract clauses` |
| SCEN-1 | `app/sim/portfolio.js#applyCampaignEvents` | `tests/contracts.test.mjs#scenario events apply at their simulation time and later tenders use the shifted price` |
| BRANCH-1 | `app/sim/worker.js#createForkRun` | `tests/browser/position.spec.js#a checkpoint branch replays the prefix and compares the same book against another future` |
| RESULT-1 | `app/sim/portfolio.js#portfolioResult` | `tests/contracts.test.mjs#nomination is idempotent, capacity is released explicitly, and delivery is recognised once`, `tests/browser/position.spec.js#a checkpoint branch replays the prefix and compares the same book against another future` |
| STATE-1 | `app/components/morph.js#morphHtml` | `tests/browser/fleet.spec.js#a snapshot tick keeps an open disclosure and keyboard focus stable` |
| NAV-1 | `app/app.js#routeFromLocation` | `tests/browser/fleet.spec.js#fleet updates without reload and ship links survive reload` |
| ERR-1 | `app/model/view.js#shipView` | `tests/browser/fleet.spec.js#an unknown ship link has an explicit not-found state` |
