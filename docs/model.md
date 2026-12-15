# The model

This is the model the repository implements. It is written down so the physical account,
the valuation and their limits are in one place.

## A cargo and a leg

A cargo is a vector of component moles in the fixed order methane, ethane, propane,
nitrogen, at a pressure and a saturated-liquid temperature. The temperature is found
through Azoth's bubble-pressure calculation. The bubble-temperature solver in the pinned
Azoth revision refuses methane-rich mixtures at these pressures: its trivial-solution
guard fires before it finds the low-temperature answer. The core therefore inverts
Azoth's bubble pressure. The physics is Azoth's; the root find is the only addition.

An interval at sea adds heat `UA (T_sea - T_cargo) dt` to the cargo. At fixed pressure,
the core asks Azoth for the equilibrium split at the resulting molar enthalpy. The vapour
formed is removed in one of four ways:

- burned in the main engines, up to their demand;
- burned to power the reliquefier;
- reliquefied and returned to the cargo;
- vented.

Reliquefaction work is a ship parameter in J/mol of vapour. Fuel gas burned for it is
taken from the vapour stream at the engine's efficiency. Returned liquid mixes with the
remaining cargo and Azoth is asked for the new saturated state. The heat the plant removes
is the closing term of the energy account, calculated from the enthalpies rather than
assumed. The ledger records heat in, vapour generated, each disposition, bought fuel
energy, enthalpy in and out, and heat rejected.

## A voyage

`Voyage` owns the cargo, ship, route, clock, decisions and the information available. A
full leg is divided into `Ship::substeps` fixed model ticks. Advancing by several ticks,
or by one tick several times, produces the same sequence of physical states. A decision
stops the clock; time does not pass through a decision until an action is chosen.

At a decision point the operator chooses a next location and a gas-handling policy for
the next leg. Between decisions the handling is fixed. The ship does not divert mid-leg.

The market has a path that will be revealed and a belief the operator currently holds. The
session stores the hidden outcome separately from the belief it passes to valuation. At a
non-hub arrival the node's branches resolve to one node, the belief collapses to it, and a
decision is opened. Before that point, changing the hidden outcome changes neither the
valuation nor the chosen action. The demonstration has one reveal and two outcomes.

## A market and a value

A market node is what is knowable at one decision time: a forward price per joule at each
consuming hub, a bought-fuel price, a discount factor for the following interval, and the
possible nodes that follow. Each branch has a probability. Prices at a node are the
values known there; a terminal voyage to a hub sells at the current node's hub price and
is discounted over the interval. A transit to another decision point moves to a branch,
whose prices are not known when the action is chosen.

At a hub the cargo is sold. Elsewhere the operator chooses a next location and a gas
handling policy. Handling options are engines on cargo vapour without reliquefaction,
engines on cargo vapour with reliquefaction, and engines on bought fuel with
reliquefaction. Leaving the engines on bought fuel while venting all vapour is omitted:
it ends with the same cargo and a larger fuel bill than burning that vapour.

The value of a state is the best action's fuel cost plus the discounted,
probability-weighted value of the states that follow. Because the action is chosen before
the branches resolve, a branch's price cannot affect the choice at its parent.

The demonstration market is built by the core from explicit controls: a forward price, a
destination spread, a pricing weight for the A-tight outcome, a fuel price and a discount
factor. The pricing weight is a weight in the valuation, not a forecast. The two-outcome
tree is not checked for no-arbitrage relationships beyond positive discount factors and
probability weights that sum to one.

### A position part-way through a leg

A sailing position can be valued without changing the clock. The remaining ticks of the
committed leg are sailed with the leg's fixed handling. On arrival the choices that remain
are optimised under the belief at that point. The discount factor is applied for the
remaining fraction of the leg, `d ** (remaining_ticks / total_ticks)`. A position at the
start of a leg therefore has the same value as the action that was chosen there.

### What is reported

The session reports flexible value, the value committed to each reachable hub, and their
difference. The flexible and committed values are computed together so the display does
not subtract separately rounded numbers. Option value is the full value minus the best
value under a network restricted to one hub. It measures destination flexibility, not
every option a real contract might carry. After the branch is revealed, no destination
uncertainty remains: the flexible plan equals the best single-hub commitment and option
value is zero, even though the operator still chooses a hub.

Boil-off has no separate price. The session reports a replacement-value counterfactual:
restore the material that was aboard at departure and value both that cargo and the
current cargo under the same information and remaining choices. Their difference is the
value of the material no longer aboard. It is not an additive cost forecast and should not
be read as a boil-off price. If no material has been lost, the difference is zero.

## Assumptions

- The cargo is saturated liquid, with no vapour heel and no tank-pressure dynamics. All
  vapour formed in a substep leaves or is condensed before the next.
- A single tank system is represented by one UA and one cargo state.
- Reliquefaction is a black box with a fixed work per mole and a fixed conversion
  efficiency. Its heat rejection is inferred from the cargo energy balance.
- The EOS is Peng-Robinson through Azoth. The component set is fixed at four. The model
  is not calibrated to a ship, a terminal or a cargo specification. The reference inputs
  are documented in [`provenance.md`](provenance.md).
- One market interval is one voyage leg, and all legs in a demonstration use the same
  duration. Weather, port congestion, canal constraints and ship availability are outside
  the model.
- The market is exogenous. The desk's actions do not move prices. Scenario weights are
  inputs and are not checked for no-arbitrage.
- Project contracts, capacity sharing, third-party volume, CAPEX, financing and tax are
  not in this piece.

## What extends it

A contract is a restriction on actions plus cash consequences attached to states. A
project is many valuations sharing capacity and commitments. A live feed is another
producer of market nodes and observations. Third-party volume compares the value of the
desk's operation with a counterparty's price. Each attaches at the boundary of this
model; none requires a second account of the cargo or of value.

## Verification

The core tests assert that material, species and energy close across a voyage step, that
the reliquefaction route changes delivered cargo and fuel together, that more permitted
destinations cannot lower value, that the flexibility gap is the difference from the best
single-hub commitment, that more heat with no use for the vapour lowers value, and that a
decision under an unresolved branch is worth less than the same decision made with
hindsight.

The voyage tests assert that splitting an advance does not change the voyage, that the
cumulative ledger closes, that two hidden outcomes give the same values and decisions
before they are revealed and diverge after, that an unavailable choice changes nothing,
that the value at the start of a committed leg equals the chosen action's value, and that
the boil-off counterfactual is the revalued difference between the restored and current
cargo. A reference-case test over `cases/demo.json` checks the recorded cargo value,
destination flexibility, boil-off rate, branch outcomes and zero-spread commitment. Rust,
Python and the WASM binding use the same session and market inputs. The cargo desk runs this
model only in a separate advisory valuation worker, on a case built from the accepted
snapshot's physical state, feed diversion terms and an explicit versioned assumption set; the
commercial authority and command path never import or run it.
