# The physical model and routes

The repository contains two physical models with different jobs. The **desk simulator** in
`app/sim/` keeps a fleet moving, produces cargoes and delivers them so that the commercial
book has something to trade. The **Rust core** in `core/` models a cargo's composition and
energy through a voyage and values decisions under uncertainty. The first is deterministic
bookkeeping over routes and parcels; the second is the thermodynamic model behind the
advisory valuation. Confusing the two would overstate what the desk simulates and understate
what the valuation does.

## The desk simulator

A vessel belongs to a route plan supplied by the scenario. The plan is a sequence of ports and
sea paths, including laden and ballast legs, with timings derived from distance and speed. A
vessel's position at a simulation time is a point along the active path. The simulator
advances by simulation time, so the same elapsed time produces the same progress regardless
of how the page is rendered or how often snapshots are requested.

Routes are built ahead of time by the tools in `tools/routes/` and stored in
`app/data/routes.json`. Each path is a sequence of coordinates that avoids land and, where
needed, passes through a modelled canal. The simulator does not search for a route when a
vessel is diverted. It selects the appropriate precomputed path for the origin and
destination, checks that the ship may use it and moves the vessel along it. This is why the map
can promise that a drawn route is the one being followed.

Canals are not ordinary waypoints. The canal data in `app/data/canals.json` contains
centre-lines and dated rule snapshots: limits on a ship's dimensions, draft or other
characteristics and the conditions under which a transit is allowed. `app/sim/canals.js` decides
whether a ship may use a canal and which restrictions apply at a simulation date. A route that
requires a canal the ship cannot transit is not available. The [canal model](../reference/canals.md)
states the rules and their sources; the geometry validator in `tools/routes/` keeps the paths
consistent with the geography.

### Cargoes in the desk

A cargo appears when a laden leg begins. Its identity, vessel, loading port, destination,
volume and energy come from the scenario's ship and cargo policy. The simulator reduces the
remaining energy as the voyage progresses, using a boil-off rate for the voyage rather than a
full equilibrium calculation. It records the cargo's revision and its physical metadata so
that views and the advisory valuation can refer to the same parcel. It does not calculate a
new thermodynamic state at every tick.

The cargo's commercial state, such as available, reserved or committed, is not a physical
fact and is not owned by this simulator. The physical simulator supplies the cargo record and
later delivery facts; the commercial authority attaches bids, agreements, contracts,
nominations and settlements. The boundary matters at delivery: the simulator reports that a
cargo reached a port with a quantity; the authority decides which nomination that evidence
fulfils and whether a ledger entry is due.

A cargo's destination is part of its physical plan. A diversion changes that plan only when
the authority accepts an effective diversion and the simulator can execute it. An alternative
destination in the cargo's optionality data is a permitted possibility, not a second plan.
This is the physical basis for the rule that a flexible contract cannot move a ship.

### What the desk does not model

The desk simulator does not model weather, port congestion, tides, currents, dynamic routing,
tugs, collision risk, ship-to-ship transfers, tank stratification or detailed cargo
operations. It does not optimise speed continuously; the plan supplies a speed and the vessel
follows it. It does not model a multi-tank ship or a thermodynamic tank state. Those are
deliberate simplifications that keep the commercial exercise legible and deterministic. The
[provenance document](../reference/provenance.md) records the basis and limits of the inputs.

## The Rust core

The core models one cargo as a vector of component moles, in the order methane, ethane,
propane and nitrogen, at a pressure and a saturated-liquid temperature. The thermodynamic
properties and phase equilibrium come from the pinned Azoth library. The core finds the
saturated state by inverting Azoth's bubble-pressure calculation; that inversion is the only
addition to the property calculation. The component set and properties are not calibrated to a
particular cargo specification.

### A leg at sea

During a leg, heat enters the cargo at a rate proportional to the temperature difference
between the sea and the cargo, with a ship-specific heat-transfer coefficient. At the new
enthalpy the core asks Azoth for the equilibrium split between liquid and vapour. The vapour
formed can be:

- burned in the main engines, up to their demand;
- burned to power the reliquefier;
- reliquefied and returned to the cargo;
- vented.

The model records each disposition. Reliquefaction consumes work per mole of vapour with a
specified efficiency; the fuel used for it comes from the vapour stream. Returned liquid mixes
with the remaining cargo and a new saturated state is found. The heat rejected by the plant is
calculated from the enthalpy change rather than assumed. The ledger tracks heat in, vapour
generated, each disposal route, bought fuel, enthalpy in and out, and heat rejected. This is
an accountable physical balance, not a boil-off percentage applied to a cargo's value.

### A voyage and a decision

A voyage is divided into fixed model ticks. Advancing by several ticks at once, or one tick at
a time, produces the same sequence of physical states. A decision stops the clock: time does
not pass through a decision until the operator chooses an action. Between decision points the
chosen gas-handling policy is fixed. The ship does not divert in the middle of a leg.

The market is a tree. A node is what is knowable at one decision time: forward prices at the
consuming hubs, a bought-fuel price, a discount factor and the nodes that can follow, with
weights for those branches. The session keeps the hidden outcome separate from the belief the
operator holds. At a hub the cargo is sold. Elsewhere the operator chooses the next location
and handling policy. The value of a state is the best action's fuel cost plus the discounted,
weighted value of the states that follow. Because the action is chosen before the branches
resolve, changing a hidden outcome cannot change the decision at its parent.

A position part-way through a leg can be valued without changing the clock: the remaining
ticks are sailed under the committed handling and the choices on arrival are optimised. The
[model specification](../reference/model.md) gives the definitions and assumptions; the
[valuation chapter](valuation.md) explains how the result is presented and why it is not a
financial option price.

## Two models, one vocabulary

The desk and the core both speak of cargoes, destinations, voyages and choices, but they use
them at different levels. The desk needs cargoes to appear, move and arrive so that contracts
can be performed. The core needs a cargo's material and energy to respond to a voyage so that
the value of a decision can be calculated. The advisory valuation receives a cargo and its
physical inputs from the page and runs the core; the commercial authority never calls the
core and never uses its number as a price or a delivery fact.

This separation is what allows the desk to remain fast and deterministic while the valuation
is a heavier calculation that may be unavailable if WebAssembly cannot load. It also keeps the
model's physical claims honest: the thermodynamic ledger is tested in the Rust core, while the
desk's cargo depletion is a stated simplification, not an unacknowledged attempt to reproduce
it.
