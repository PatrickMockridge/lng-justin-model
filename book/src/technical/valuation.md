# Valuation and option value

The advisory valuation is the part of the app that asks what a cargo might be worth if the
operator could choose among the destinations and cargo-handling policies available. It is
computed by the Rust core and shown in the cargo workspace. It is separate from the commercial
authority, separate from the scenario result and separate from the market's bids. Understanding
what the model optimises explains both its usefulness and its limits.

## The problem the model solves

A voyage does not have a single fixed future. At some point the operator may choose a
destination, a route or a way of managing boil-off. The outcome of that choice depends on
prices that are not yet known. A valuation has to distinguish what is known now from what will
be learned later and decide in the right order.

The core represents this as a tree of market nodes. A node contains the forward prices at the
consuming hubs that are knowable at that decision time, a bought-fuel price, a discount factor
for the interval that follows and the possible nodes that can follow it, each with a weight.
At a hub the cargo is sold. At another decision point the operator chooses among available
locations and gas-handling policies. The chosen action is taken before the next node is
revealed.

The value of a state is computed backwards from the end of the horizon:

```text
value(state) = best over actions of [ immediate fuel cost
              + discount × Σ (weight × value(next state)) ]
```

The action is the same for every branch that follows it; the branch's price can affect the
value but not the choice at its parent. This is the basic difference between an adaptive
decision and a decision made with hindsight. A high value in one branch cannot be used to
justify an action that would have been different if the operator had known which branch would
occur.

The physical state that enters this calculation comes from the core's cargo model, described
in the [physical chapter](physical.md). Heat ingress changes the cargo; the handling policy
changes how much vapour is burned, reliquefied or vented and therefore what arrives. The
market and physical calculations are not two independent valuations: a destination's value
depends on how much cargo reaches it, and that depends on the handling chosen before arrival.

## What is reported

The session computes several related quantities together so that the displayed differences do
not depend on separately rounded numbers.

**Flexible value** is the best value from the current state when the operator may choose among
the destinations and handling policies available in the model. **Committed value** is the best
value obtainable when the destination network is restricted to one hub. The difference is
reported as option value or the flexibility gap. It measures the gain from being able to choose
among destinations relative to committing to the best single hub. It is not a forecast of the
benefit of a particular destination, and it is not the sum of the values of every contractual
right in the real world.

After an uncertain branch has been revealed, destination uncertainty in the model is gone. The
flexible plan and the best single-hub commitment may still involve a choice, but there is no
remaining uncertainty across which to exercise it, so the flexibility gap is zero. This is a
useful check on the interpretation: the number measures the value of information plus the
ability to respond, not the mere existence of more than one port.

The model also reports the value of a position part-way through a leg. The remaining ticks
are sailed under the committed handling, then the choices on arrival are optimised under the
current belief. The discount factor is applied for the remaining fraction of the leg. A
position at the start of a leg therefore agrees with the action chosen there, which makes the
voyage value path-consistent.

A separate calculation addresses material lost through boil-off. The session restores the
material that was aboard at departure, values both that cargo and the current cargo under the
same information and remaining choices, and reports the difference. This is a
replacement-value counterfactual, not an additive cost forecast. If no material has been lost
the difference is zero. It should not be read as a price per tonne of boil-off or added to a
freight invoice.

## What the model assumes

The model is deliberately small and its assumptions are part of its output.

- The cargo is a saturated liquid with four components and no vapour heel. Pressure dynamics
  are not modelled. Vapour formed in a tick is disposed of before the next tick.
- A ship is one tank system with one heat-transfer coefficient and one cargo state.
- Reliquefaction is a fixed work per mole with a fixed conversion efficiency and a heat
  rejection derived from the cargo's energy balance.
- The equation of state and equilibrium calculations come from Azoth. The model is not
  calibrated to a ship, terminal or cargo specification.
- One market interval is one voyage leg. Weather, port congestion, canal queues and ship
  availability are outside the model.
- The market is exogenous. The operator's decisions do not move prices.
- The scenario weights are inputs. The model checks that discount factors are positive and
  that weights sum to one; it does not check that the tree is free of arbitrage.

The last point is important when comparing the output with a financial option. In a complete
market, an option price can be derived from tradable prices and a no-arbitrage relationship.
Here the "underlying" is a spread between netbacks affected by freight, fuel, cargo state and
terminal access, and the right cannot be freely traded or continuously hedged. The weights
express the operator's or scenario's view of uncertainty. The value is therefore a
decision-analysis value under those assumptions, not a market-clearing premium.

The worked example in the [optionality chapter](../fundamentals/optionality.md) shows the same
arithmetic in a two-destination case. If the future destination netback is either 6 or 14 with
equal weights and the alternative is 9, choosing after the outcome is known is worth 11.5 on
average, while the best fixed destination is worth 10. The flexibility gap is 1.5. If the
probabilities change, the gap changes; if the decision must be made before the outcome is
known, the gap disappears. The app's model generalises that comparison with a cargo that
changes physically and a set of handling choices.

## Isolation and provenance

The valuation runs in `app/model/valuation-worker.js`, which loads the WebAssembly binding and
calls the Rust core. The page supplies a cargo state and assumptions; the worker returns a
result with the assumptions and a version. The assumptions can be edited in the valuation
section and are shown with the output so the result can be reproduced. The provenance
document records the basis of the physical inputs and the market controls.

The worker is not reachable from the commercial authority. A valuation result is not a bid, a
contract price, a delivery fact or a scenario ledger entry. Its failure is a failure of the
advisory section only: if the WebAssembly module is missing, or the worker cannot start, the
desk can still be operated and the commercial records remain valid.

This isolation is the practical expression of the distinction in the introduction. The market
and the contracts say what can be traded and what was agreed. The valuation says what the
model thinks a choice is worth under its stated inputs. A user who wants to know what a
strategy earned should look at the scenario result; a user who wants to understand why
flexibility has value should look at the valuation and its assumptions.

## Why this is not Black–Scholes

A Black–Scholes price relies on assumptions that do not hold here: continuous trading in the
underlying, the ability to hedge in small quantities, a specified stochastic process for a
tradable price, and a market in which the option can be replicated. The app has a physical
cargo, discrete destinations, a ship that cannot exercise at will and a tree whose weights are
inputs. Its calculation is closer to a real-options decision tree than to a financial option
price. That is appropriate for the question it asks, and it is why the interface calls the
output advisory and keeps it out of the commercial result.
