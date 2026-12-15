# Physical cargo desk and demo commercial contract

This document defines the simulated commercial record behind the LNG cargo desk. It is
normative for the market and command behaviour in `app/sim/` and for how the page presents
it. The feed owns instruments, observations, constraints, instructions, agreements and
contracts; the page owns selection, presentation and the review sheet. The Rust valuation
model is advice under stated assumptions and is kept outside the commercial authority.

## First release scope

The desk is a **seller of an in-transit, whole cargo**. A cargo is not a fungible ticker:
its identity, revision, quantity, quality, load port, planned discharge, diversion terms
and commitment state travel with it.

In scope:

- firm, versioned, destination-specific whole-cargo bids from pre-cleared simulated buyers,
  with explicit expiry, revision and withdrawal;
- a sale workflow: review an exact bid version, submit an instruction, follow an agreement
  recorded by the feed, and follow documentary confirmation to a contract;
- diversion rights with eligible destinations, charges, deadlines and operational
  acceptance, where only an effective diversion changes the physical route;
- a work queue ordered by simulation deadline, a cargo workspace with the map retained, a
  review sheet, and a trade book of agreements, contracts, obligations and cargo
  commitments;
- advisory destination, diversion and marginal boil-off valuations from the Rust core in a
  separate worker, carrying model version, inputs, assumptions and calculation time.

A later slice, specified below, adds first-class volume contracts, route-locked voyages, a
trading-house book of cargo nominations, deterministic scenario tracks and replayed branches.
Still out of scope: negotiation, partial physical cargoes, counteroffers, amendments to signed
contracts, rival trading houses, derivatives, cash balances, margin, settlement, invoicing,
credit, tax, discounting and a full accounting ledger.

## Definitions

- **Cargo**: a feed record with `id`, `revision`, `vesselId`, product, volume, energy and
  physical state (`composition`, `totalMoles`, `pressurePa`), load port, loaded time,
  planned discharge, and (while open) diversion optionality. The feed's simulator supplies
  the physical boil-off that reduces `totalMoles` and `energyGJ` during the laden leg.
- **Indicative quote**: a clearly labelled reference observation on a cargo. It is not a
  bid and no control acts on it.
- **Firm bid**: an authoritative feed instrument offered by a named pre-cleared buyer for
  one cargo identity and revision, one destination, a price unit and basis, a quantity
  basis, delivery terms, conditions, expiry and a stable bid id plus version.
- **Bid validity**: `current`, `pending`, `revised` (superseded), `withdrawn` or
  `expired` by simulation time. Expiry is exclusive: the instant of expiry is expired.
  Cargo eligibility is checked separately: missing cargo, revision change, locked cargo,
  changed destination, an active sale reservation or commitment, or a pending/effective
  diversion make a current bid ineligible. Ineligible is not expired.
- **Diversion right**: an authoritative feed term on a cargo while its window is open:
  junction, deadline `closesAtMs`, eligible destinations and charges.
- **Instruction**: a command sent by the page with a stable id. One of `submitCargoSale`
  or `submitDiversion`. Its status is `sending` (page has not received an
  acknowledgement), `received` (authority recorded it), `processing`, `rejected` or
  `completed`. Rejections carry a block code and a reason.
- **Reservation**: the capacity held by an accepted sale instruction before agreement:
  the cargo is `reserved` and its sale value is counted against limits. A rejected
  instruction reserves nothing.
- **Agreement**: a sale record created by the authority when the feed snapshot records
  agreement. `status` is `agreed`, `confirmed` or `failed`. At `agreed` the cargo becomes
  `committed`, even before documentary confirmation.
- **Contract**: the record created when confirmation happens. Confirmation records the
  contract; it is not a second opportunity to sell the cargo.
- **Diversion request**: created by an accepted `submitDiversion` instruction. Its state is
  `requested`, `awaiting_acceptance`, `effective` or `refused`. Submission alone changes
  nothing physical.
- **Commitment**: per-cargo state `uncommitted`, `reserved` or `committed`. A cargo has at
  most one live commitment.
- **Connection**: what the page knows about the feed (`live`, `stale`, `closed`). It is
  separate from bid validity, instruction status, agreement status and diversion state.
  Losing the connection masks live amounts and prevents new page actions; it never
  pretends a bid expired, an instruction was rejected or an agreement was cancelled.
- **Simulation clock**: epoch milliseconds plus pause flag and speed multiplier. Deadlines,
  bid validity, agreement timing and diversion acceptance only move when simulation time
  moves. Pausing freezes the simulated market as well as the ships.

## Demo sale template

The simulation uses one explicitly labelled template, not a claim about market standard.

| Term | Demo value |
| --- | --- |
| Template | `demo-des-whole-cargo-2026-12` v1 |
| Incoterm / delivery terms | Delivered ex-ship (DES) |
| Price unit | USD/GJ |
| Price basis | Delivered ex-ship at the nominated discharge port |
| Quantity basis | Whole cargo, feed-supplied energy at loading |
| Delivery window | Within 24 h of arrival at the nominated discharge port (simulated) |
| Title transfer | On documentary confirmation and discharge (simulated) |
| Payment terms | Not modelled in this release |
| Conditions | Whole cargo only; buyer pre-cleared in the simulation; no counteroffers or amendments; no cash settlement, margin or credit model |

The page never calculates a bid price or total contract value. Every amount on a bid,
agreement and contract comes from the feed record.

## Demo market mechanics

- **Buyers**: `app/sim/buyers.js` generates deterministic requirements from the scenario
  seed, buyer catalog and cargo physical/delivery facts only. It never reads the
  indicative quote, the desk valuation model or any authority record, so the simulated
  market is not quoting the desk's own advice back to it.
- **Bid schedule**: bids are issued when a cargo is first seen available. Validity is 4 to
  8 simulation hours depending on the deterministic requirement. Some requirements revise
  the bid after 2 hours (version 2, previous version superseded); others withdraw after 3
  hours. Expiry, revision and withdrawal are explicit observations with simulation
  timestamps.
- **Workflow timings** in the demo: processing due after 5 simulation seconds, agreement
  60 seconds after instruction receipt, documentary confirmation 300 seconds after
  agreement; diversion dispatch after 5 seconds and operational acceptance 90 seconds
  after the request.
- **Operational acceptance**: the demo terminal policy accepts most eligible diversion
  destinations and refuses `kochi` and `incheon` with a stated reason. Acceptance is a
  deterministic simulated terminal response, separate from the desk valuation model.
- **Risk limits**: four limits are checked against reservations and commitments, never
  against model value:

  | Limit | Demo value |
  | --- | --- |
  | Maximum uncommitted cargo energy | 120,000,000 GJ |
  | Maximum aggregate agreed sale value | USD 250,000,000 |
  | Maximum buyer concentration (per buyer) | USD 90,000,000 |
  | Maximum diversion cost | USD 5,000,000 |

- **Divert charge**: USD 350,000 per exercise in the demo template. It is held while a
  diversion request is pending or effective and released on refusal.
- **Reference observation**: the existing indicative price, cargo value and diversion
  value remain visible only as clearly labelled reference observations. No instruction or
  limit reads them.

## Authority and command rules

The commercial authority is deterministic and incremental: it holds state on an explicit
simulation clock rather than recomputing the world from wall-clock time.

- `app/sim/commercial.js` owns state, instruments, buyer schedules, reservations,
  agreements, contracts, limits and time-based transitions, and constructs the canonical
  snapshot's `commercial` section.
- `app/sim/commands.js` handles command ingress, authority receipt order, idempotency,
  validation, reservation and commitment.
- `app/sim/engine.js` remains physical and is told about a diversion only once that
  diversion is effective.
- `app/sim/worker.js` hosts the authority, advances simulation time explicitly on a timer,
  processes commands in order, and posts complete versioned snapshots and
  acknowledgements. Network latency, lost acknowledgements and disconnection sit at this
  boundary; they may delay what the page knows, never change what the authority did.
- `app/feed/contract.js` validates snapshot schema version 2 and commercial schema
  version 1, including versioned bid, diversion, instruction, agreement and contract
  records.

Validation rules enforced by the authority, independent of page controls:

1. A command must carry a non-empty stable `id`. A repeated id returns the original result
   as a duplicate and creates no second effect, even after agreement or confirmation.
2. A sale names `cargoId`, `cargoRevision`, `bidId` and `bidVersion`. It is rejected with a
   visible code and reason when the bid is missing, names another cargo, is not current
   (pending/expired/withdrawn/revised), the cargo is missing, locked or at another
   revision, the destination changed, the cargo is reserved or committed, a diversion is
   pending or effective, or a risk limit would be exceeded.
3. An accepted sale records `received`, reserves the cargo and limit capacity, and
   schedules processing and agreement. A second sale instruction cannot also succeed.
4. An agreement is created only when simulation time reaches the agreement point and only
   by the authority. Cargo becomes committed at agreement. Documentary confirmation later
   changes agreement status to `confirmed` and creates the contract. Failure or rejection
   releases any reservation or held charge capacity.
5. A diversion names the cargo revision, diversion id and destination. It is rejected when
   the right is missing, the window is closed, the destination is not eligible, the cargo
   is locked/reserved/committed, a diversion is already active or a limit would be
   exceeded. It reserves diversion charge capacity and records `requested`, then
   `awaiting_acceptance`, then `effective` or `refused` by simulation time.
6. Every accepted or rejected instruction, bid revision, withdrawal, expiry, reservation,
   agreement, commitment, confirmation and diversion transition is appended to the feed
   audit with a simulation timestamp and its reason.

## Diversion effectiveness

A diversion request is commercial until operational acceptance resolves it. The
authority passes effective diversions to `app/sim/engine.js` by cargo id. Only after
acceptance is `effective` with an `effectiveAtMs` at or before snapshot simulation time
does the engine build the vessel's route and destination to the new port on that
snapshot. A refused diversion changes nothing: ship, route, cargo destination and
charges are as before, and the charge capacity is released. An effective diversion also
closes the cargo's remaining optionality and changes its feed destination, making stale
bids for the old destination ineligible.

## Advisory valuation and model provenance

The advisory valuation is conditional model output, not a market fact.

- **Core case adapter**: `app/model/valuation.js#buildCoreCase` builds a core case
  document from the accepted snapshot: cargo composition, total moles and pressure; ship
  UA, propulsion power, substeps and reliquefaction parameters; remaining route duration;
  and the network of the planned destination plus open diversion destinations from the
  feed's diversion right. Market assumptions supply a single-node forward price per
  destination, bought fuel price, discount factor and sea temperature.
- **Required assumptions**: forward price (USD/GJ), bought fuel price (USD/GJ), discount
  factor in (0, 1] and sea temperature (K), with an assumption set id and version. Missing
  or invalid assumptions produce **no value** and an explicit missing list, never a
  convenience default. Missing cargo physical state, vessel physical parameters or route
  duration likewise produce no value.
- **Worker separation**: `app/model/valuation-worker.js` loads the compiled WASM binding
  and calls `evaluate` and `marginal_bog_value`. The commercial authority and command
  code never import the valuation module or worker. A model failure is presented as
  unavailable and never blocks or gates a trade control.
- **Provenance**: results carry the model version, the full input summary, the
  assumption set id/version and both simulation and real calculation times.
- **Presentation**: flexible model value, best single-hub value, destination flexibility,
  the range across single-destination commitments, marginal boil-off value in USD/mol and
  a break-even forward price against a current visible firm bid, all labelled as
  conditional estimates under assumptions. Values are withheld while the feed is not
  live. The core's marginal boil-off value is what replacing lost material is worth under
  an assumption; it is not fed back into physics.

## Determinism and replay

The authority has no wall-clock dependency. The same scenario version and seed, the same
ordered commands at the same simulation times and the same explicit advances produce
identical canonical snapshots, whether the advance arrives in one step or many. A replay
instantiates a fresh simulator and authority, advances to the recorded times, delivers the
ordered commands and compares snapshots. A duplicate or lost acknowledgement cannot create
a second effect because reconciliation and retry use the same instruction id.

## Contract kinds and the trading-house book

A later commercial schema version 2 adds three instruments. A **volume contract** fixes energy over
a period and may leave origin and/or destination flexible. A **route-locked voyage** fixes a
vessel and `A → B`; its cargo must load at A and discharge at B. A **spot cargo** fixes a specific
cargo, its origin and energy, with the destination chosen once through the existing firm-bid sale.
Confirmation of a spot sale creates a spot contract and its delivery nomination in one authority
step.

Every contract and offer carries `originPolicy` and `destinationPolicy`. A policy is either a
fixed singleton port with chooser `none`, or an explicit port set with chooser `house` or
`counterparty`. There is no implicit any-port policy. An offer is a versioned, expiring
counterparty proposal published by the feed; accepting it by stable instruction id creates a
contract. Counterparties follow declared rules and do not negotiate or act strategically.

A **nomination** is the only link between a cargo and a contract. Its role is `source` for a
volume supply contract, `movement` for a route-locked voyage, or `delivery` for a demand contract.
One cargo may hold one live nomination in each role at once, so the normal integrated position —
bought on a term supply, carried on a fixture and sold on a term sale — is representable. Rules:

1. At most one live (`active` or `impaired`) nomination per cargo per role.
2. Covered energy and remaining quantity are derived from counted nominations
   (`active`, `impaired`, `fulfilled`), never stored and decremented. A whole-cargo nomination
   must fit the contract tolerance. Multiple cargoes may cover one volume contract; a physical
   cargo is never split across two delivery contracts.
3. Origin eligibility reads the cargo's immutable load port. A voyage nomination additionally
   fixes the vessel, and a destination nomination requires the accepted physical plan already to
   name the port. A nomination never changes a route.
4. A live nomination's contract destination policy must admit any diversion destination. A
   route-locked voyage admits none other than its discharge port. Releasing the nomination removes
   the block and is recorded.
5. A spot bid, reservation or confirmed spot contract holds delivery capacity. It blocks another
   delivery nomination but not source or movement nominations.
6. If a cargo revision or physical plan makes a live nomination impossible, it becomes `impaired`
   and keeps its capacity until the player re-nominates or releases it. Fulfilment is established
   only when the engine stops reporting a laden cargo that was tracked to delivery.

New idempotent commands are `acceptContractOffer`, `nominateCargoToContract` and
`releaseNomination`. Rejections carry stable codes including `origin-not-allowed`,
`destination-not-allowed`, `destination-not-planned`, `voyage-vessel-mismatch`,
`quantity-exceeded`, `role-occupied`, `delivery-reserved` and `diversion-contract-locked`.
The authority rechecks every rule; page controls only explain the same rules.

## Scenarios, branches and simulated results

The commercial configuration carries deterministic scenario tracks. A track provides scheduled
events, decision checkpoints and a horizon. Events have stable ids and apply once at their
simulation time: price-index shifts change later buyer tenders, and terminal outages change
operational acceptance. Weather is a named cause of those commercial conditions; no event changes
a vessel or route. Checkpoints freeze the book for a decision: accept or decline offers, nominate
or release cargoes, choose a physically true destination, request a permitted diversion, use the
spot sale flow, and advance.

A branch is a replay, not a second authority. Only recorded checkpoints may be forked. The worker
replays commands strictly before the fork under the chosen future track, verifies that physical
and commercial snapshots agree with the parent at the fork, and then accepts the branch. A cell
in the comparison is the same scenario with a different choice; a different track is the same
book against a different future.

Results are derived by the authority from contracts, nominations, engine delivery evidence and
instruction records: obligation cover, flexibility exercised and still open, blocks by cause, and
a bounded simulated contract ledger in USD. The ledger credits delivered term sales and spot
contracts and debits delivered term supply and performed voyage fixtures at feed-provided contract
prices, plus effective diversion charges. Nothing is recognised before physical delivery. It has
no cash balance, margin, tax or discounting and is not a forecast or the advisory valuation
model. Unfulfilled or released obligations are reported as breaches, not monetised penalties.

Commercial schema version 2 records offers, contracts with `kind`, nominations, deliveries,
ledger entries and the campaign snapshot. Version 1 snapshots remain displayable and replayable;
new commands act only on authorities carrying the version 2 state.

## Demo operator scripts

These are the end-to-end simulated operator scripts used to verify the desk.

### 1. Sell a cargo before its bid expires

1. Open the desk on a live simulated feed. The work queue lists firm bid expiries ordered
   by simulation deadline. Pause if analysis time is needed; simulation time and bid
   validity freeze together.
2. Select an available cargo whose bid is current. The cargo workspace shows the map,
   reference observation separately from the firm bid, the exact bid version, buyer,
   destination, price basis, quantity basis, delivery terms, conditions and validity.
3. Choose **Review sale…**. The review sheet displays the exact bid id and version,
   authoritative terms, cargo identity and revision, applicable limits and what submission
   will do. No price is calculated by the page.
4. Submit once. The review sheet closes and the instruction appears as `received` then
   `processing`. The cargo becomes `reserved` and limit capacity is held. No agreement is
   shown yet.
5. When a snapshot records `agreement-agreed`, the cargo becomes `committed` and the trade
   book shows the agreement awaiting documentary confirmation. A second sale cannot
   succeed while reserved or committed.
6. When a later snapshot records `contract-confirmed`, the trade book shows the confirmed
   contract and its delivery, window, title and quantity obligations.

### 2. Lose an acknowledgement

1. Submit a sale or diversion instruction from its review sheet.
2. If the acknowledgement is lost, the instruction remains locally `sending` or shows an
   acknowledgement warning with a retry action. The page does not invent a rejection or a
   success.
3. Retry, or wait for the next snapshot, using the **same instruction id**.
4. If the authority received the first delivery, the snapshot reconciles the instruction
   status and its reservation/agreement; a duplicate delivery returns the original result
   with no second reservation or agreement. If the authority never received it, the same
   id is validated once and processed once.
5. If the feed connection is stale, amounts are masked and new actions are blocked, but a
   bid is not shown as expired and an existing instruction/agreement is not shown as
   rejected or cancelled.

### 3. Exercise a refused and an accepted diversion

1. Select `lng-aurora-cargo-0` (planned `dahej`, diversion destination `kochi`) and open
   its diversion right. Choose **Review diversion…** for `kochi` and submit.
2. The request appears as `requested`, then `awaiting operational acceptance`. The ship
   destination, route and position remain unchanged on every snapshot up to acceptance.
3. Operational acceptance refuses the request with a reason. The request shows `refused`,
   the ship and cargo are unchanged, and diversion charge capacity is released.
4. Select `lng-zubarah-cargo-0` (planned `rotterdam`, diversion destination `barcelona`)
   and submit a diversion to `barcelona`.
5. After `awaiting_acceptance`, a later snapshot records `effective` with simulation
   `effectiveAtMs`. Only on that snapshot does the vessel destination and projected route
   change to `barcelona`, the cargo destination change and the remaining optionality
   close. The trade book and audit record the effective diversion and its charge.

### 4. Run a trading-house position and compare futures

1. Open **Position**. Accept the Qatar production offtake (fixed origin, flexible destination),
   the European term sale (flexible origin and destination) and the route-locked LNG Levant
   fixture (Ras Laffan → Rotterdam). The offers state what each fixes and who chooses.
2. Open the LNG Levant cargo. Nominate it as **source** to the production contract, **movement**
   to the route-locked fixture and **delivery** to the European sale. All three coexist. A
   diversion to Barcelona is blocked while the movement nomination is live.
3. Advance to a checkpoint. Accept or change a decision, then branch from the checkpoint into the
   mild-winter track. Compare runs: both branches agree before the fork and differ in prices,
   cover, flexibility used and simulated contribution at the horizon.
4. A spot sale confirmation appears as a spot contract with a delivery nomination; releasing a
   nomination returns capacity and is recorded as a breach, not hidden.

## Assumptions to validate with LNG practitioners

These are product decisions, not implementation defaults. The demo uses one explicitly
labelled template and must not present it as a market standard.

- Whether this desk sells delivered ex-ship in transit, retaining the diversion right, or
  operates on FOB terms where freight and diversion control pass differently.
- Whether price is per MMBtu or GJ, the delivered quantity and tolerance it applies to,
  and how quality and rounding are handled.
- Who may exercise a diversion, what consent and terminal acceptance are required, and
  which charges and deadlines bind.
- When a bid becomes legally binding, what “confirmed” represents, and what can still
  cause a contract to fail.
- Whether payment and credit terms would exclude a buyer before acceptance; the first
  release has no cash or credit model and must not imply that exposure is covered.

## Verification mapping

- Authority, replay, idempotency, reservation, limits, bid validity, diversion
  effectiveness and buyer independence: `tests/commercial.test.mjs`.
- Contract kinds, policies, nomination roles, origin/destination locks, derived capacity,
  spot/source coexistence, delivery settlement, campaign events and schema validation:
  `tests/contracts.test.mjs`.
- Position lanes, one cargo serving three roles, route-lock blocking and checkpoint branches:
  `tests/browser/position.spec.js`.
- Advisory case building, missing assumptions, provenance and break-even presentation:
  `tests/valuation.test.mjs`.
- Live simulated feed, pause, review sheet, agreement/confirmation, work queue, stale
  masking, lost acknowledgement, refusal/acceptance and valuation worker failure:
  `tests/browser/commercial.spec.js`.
- Observable UI clauses and traceability: [`fleet-ui-contract.md`](fleet-ui-contract.md)
  and [`ui-specification.md`](ui-specification.md).
