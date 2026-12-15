# Architecture and boundaries

The application is a static site. There is no server process holding a trading book, no
database and no login. Everything runs in the browser, and the published site is a set of HTML,
JavaScript, WebAssembly and data files. That simplicity puts the important design decisions in
the boundaries between in-browser components.

The central boundary is between the authority that decides what happened and the page that
shows it. A second boundary separates the physical-commercial simulation from the advisory
valuation. Those two separations explain most of the code's structure.

## The pieces

| Part | Location | Responsibility |
| --- | --- | --- |
| Simulation worker | `app/sim/worker.js` | Owns the scenario, clock, commercial authorities, runs and branches. Receives commands and returns complete snapshots. |
| Physical simulator | `app/sim/engine.js`, `paths.js`, `routing.js`, `canals.js` | Moves ships along supplied routes, tracks cargoes, applies canal rules and produces physical facts such as arrival and delivery. |
| Commercial authority | `app/sim/commercial.js`, `portfolio.js`, `contracts.js`, `commands.js` | Applies commercial commands, contracts, nominations, offers, bids, risk checks, scenario events, delivery settlement and the simulated ledger. |
| Simulated feed | `app/feed/` | The transport between the page and the simulation worker, including connection state and instruction requests. |
| Page | `app/app.js`, `app/model/`, `app/components/` | Holds view state, derives read-only views from snapshots and renders the interface. It does not decide commercial outcomes. |
| Map | `app/map/` | Renders the fleet with MapLibre when WebGL is available and with a 2D canvas otherwise. It draws supplied geometry and reports selections. |
| Advisory valuation worker | `app/model/valuation-worker.js`, `bindings/wasm/` | Calls the Rust core with operator-supplied assumptions and returns an estimate. It cannot change the simulation. |
| Rust core | `core/`, `bindings/rust/`, `bindings/python/` | The thermodynamic voyage model and its value calculation, plus Python access. Used for valuation and analysis, not by the commercial authority. |
| Data | `app/data/`, `app/sim/scenario.js` | Routes, canals, land geometry, ports, ships, counterparties and scenarios. Versioned inputs, not live feeds. |

The page loads the simulation worker and the valuation worker separately. The simulation
worker owns the authority for each run. The page sends it structured instructions and receives
snapshots, run summaries and request results. Nothing in the DOM is a source of commercial
truth: a number entered into a form is a view input until the worker has accepted an
instruction based on it.

## One authority per run

Inside the simulation worker, an authority combines the physical simulator with the commercial
model. A command is submitted with a stable identifier. The authority checks it against the
current state, may advance or mutate the simulation through defined transitions and returns an
accepted, rejected or duplicate result. Time events, such as a bid expiring or a cargo
arriving, are processed by the same authority as simulation time advances.

The commercial code does not own a second copy of the fleet. It reads physical facts from the
simulator and records commercial facts alongside them. When it needs a physical change, such
as an effective diversion, it asks the physical side to make the change and records the
commercial consequence. A destination in a contract is not allowed to disagree with the
vessel's plan; the rules in `app/sim/contracts.js` check the plan before a nomination can use
it.

Each run has its own authority and command history. The main run is created at startup. A
branch is created by replaying the parent's commands on a fresh authority under the chosen
future and checking that the states agree at the fork. After the fork it is a normal run with
its own authority. It is not a second market operating on the same ships.

## Why the simulation is in a worker

The worker gives the simulation a single execution context outside the rendering thread. A
slow render, a layout change or a map redraw cannot interleave with a state transition. It
also makes the command interface explicit: the page cannot call an internal mutation function
because it has no reference to the authority object. Everything crosses as a message.

The cost is that all displayed data is a copy. The page must validate and display snapshots
rather than assuming its local objects are the authority's objects. The [feed
chapter](feed.md) describes the snapshot contract and the [commercial
authority](commercial.md) chapter describes the command rules.

## The advisory boundary

The advisory valuation is not part of the commercial authority and is not in the simulation
worker. It runs in its own worker and loads a WebAssembly build of the Rust core. The page
sends it a cargo state and assumptions; it returns a valuation result. It has no command
channel to the simulation. It cannot accept a bid, change a destination, create a nomination or
alter a scenario.

This is enforced structurally rather than by convention. The valuation worker's only outputs
are valuation results. No commercial module imports the core, and no core result is accepted as
delivery evidence or a contract price. If the WebAssembly build is missing or the valuation
worker fails, the desk still operates; the advisory section reports that it is unavailable.

The same separation exists within the repository's language surface. The Rust core is used by
tests, Python analysis and the valuation worker. The JavaScript simulation has its own
lighter model of the fleet and cargoes. They share concepts, not code or state. The [physical
model chapter](physical.md) explains what each one does.

## Determinism and replay

The authority has no dependence on wall-clock time. Its clock is a simulation value advanced
by explicit steps or commands. Its decisions use scenario data and inputs from the simulation,
not the current date or a random number generator. Given the same scenario, starting state,
command sequence and times, it produces the same state and the same snapshot.

Determinism is what makes a branch meaningful. The worker can replay a prefix and compare it
with the parent because there is no hidden source of variation. It is also what makes the
tests useful: a scripted sequence of commands can assert not just that the final screen looks
right but that the contracts, nominations, delivery evidence and ledger obey the invariants.

The map, the page's scroll position and the valuation worker are not deterministic in this
sense and do not need to be. They are outside the state that defines a run. Reloading the page
starts a new run; it does not reconstruct a commercial book from the browser's presentation
state.

## Where to read next

The chapters that follow take the boundaries in turn: physical facts and routes, commercial
rules, scenarios, valuation, feeds, interface and finally the build that puts them on a static
site.
