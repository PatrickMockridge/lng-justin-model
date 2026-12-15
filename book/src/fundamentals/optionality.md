# Optionality and option pricing

A price tells you what a transaction is worth if you commit to it. Much of the value in LNG
comes from not having to commit yet. A ship may be able to reach two terminals; a contract may
let a buyer choose the destination after seeing next winter's demand; a seller may be able to
supply from more than one plant. These are rights to decide later, and they are worth something
even though no one has traded them on an exchange.

Financial options are the best-developed language for that kind of value, but the analogy has
limits. This chapter introduces the financial idea, shows how a decision under uncertainty is
valued, and explains what the app calls option value. It is not a guide to trading derivatives.

## What a financial option is

A **call option** gives its holder the right, but not the obligation, to buy an asset at a
fixed strike price before or at a fixed expiry. A **put** gives the right to sell at the strike.
The holder pays a **premium** for the right. The seller, or writer, receives the premium and
takes the obligation to perform if the holder exercises.

At expiry, a call on an asset worth `S` with strike `K` is worth `max(S − K, 0)`. A put is
worth `max(K − S, 0)`. This is the **intrinsic value**. Before expiry, an option usually trades
for more than its intrinsic value; the difference is **time value**. The holder can wait, see
how the underlying price moves and decide later, while the most they can lose is the premium.

The premium depends on several things:

- how far the strike is from the current price, and whether the option is in, at or out of the
  money;
- how much time remains;
- how volatile the underlying is expected to be;
- interest rates and the cost of carrying the underlying;
- the possibility of income or storage costs from holding it.

Volatility matters because an option's payoff is asymmetric. A rise in the underlying helps a
call without a corresponding obligation to absorb a fall: the holder can leave the option
unexercised. More uncertainty about the future price increases the chance of a large favourable
move and the value of being able to wait, although the exact effect depends on the option and
the assumptions.

A financial option's price is not simply the probability-weighted payoff under a forecast.
In a deep, continuously traded market, the option can be replicated by trading the underlying
and borrowing or lending. The absence of arbitrage then pins down its price, often expressed as
a discounted expectation under risk-neutral probabilities rather than the real-world
probabilities an analyst might forecast. The **Black–Scholes** model is the best-known closed
form for a European option under a particular set of assumptions: continuous trading, no
transaction costs, a known volatility, a lognormal price process and a market in which the
underlying can be traded in the required amounts. The assumptions are not a description of LNG.

## A decision is not always a traded option

In LNG, the right to choose a destination is usually embedded in a physical contract and a
voyage. It cannot be separated and sold freely, and it cannot be continuously hedged by
trading a small amount of the underlying. The underlying itself is not a single quoted security;
it is a spread between two netbacks that depends on freight, fuel, quality, timing and the
availability of a ship. Exercise requires a physical act: changing the destination of a vessel,
arranging terminal acceptance and bearing whatever cost the change incurs. It may be possible
only within a window and only with the agreement of the charterer or buyer.

This is the setting of a **real option**: a decision about a physical asset or contract that
has option-like features. Real options are analysed with the same logic of comparing the value
of acting now with the value of waiting, but the valuation has to respect physical and
contractual constraints. In a complete financial market, the value of the right can be derived
from a replicating portfolio. Where the market is incomplete, the analyst chooses a model of
uncertainty and a way of valuing it, and the result is a value under those assumptions rather
than a market price. That distinction will matter when reading the app's output.

## A destination example

Suppose a cargo is at sea and can still reach either destination A or destination B. To keep
the arithmetic simple, ignore discounting, taxes and the cost of changing the route, and
measure everything as a netback per unit of energy after the voyage has been paid for.

Destination A gives a certain netback of 9 dollars per GJ. Destination B's netback will be
known in one week, when a terminal outage or a price move is resolved. It will be either 6 or
14 dollars per GJ. Suppose the best estimate assigns equal probability to the two outcomes.
The obligations in the contract allow the ship to go to either destination after the outcome
is known, and the ship has enough time to do so.

If the decision had to be made today, the choices would be:

- choose A and receive 9;
- choose B and receive an expected `0.5 × 6 + 0.5 × 14 = 10`.

The best commitment today is B, worth 10. If the decision can wait, the ship will choose B when
the outcome is 14 and A when the outcome is 6. The expected value of that policy is:

```text
0.5 × 9 + 0.5 × 14 = 11.5
```

The flexibility is worth 1.5 per GJ over the best fixed commitment. The value comes from the
combination of uncertainty and the ability to delay the decision. If the outcome were known
today, the best choice would already be available. If the ship had to commit before the
outcome was known, waiting would buy nothing. Neither uncertainty alone nor flexibility alone
is enough; they must meet.

There are two useful ways to express the same arithmetic. Relative to committing to A, the
right to choose B after seeing the outcome is worth the expected value of `max(B − A, 0)`,
which is `0.5 × 5 = 2.5`: the right is exercised only when B is better. Relative to the *best
fixed plan*, which is committing to B at an expected 10, the value of flexibility is 1.5. Both
statements are correct; they compare the right with different alternatives. The second is the
one this repository calls the flexibility gap. It asks what the ability to choose is worth
after allowing the operator to commit to the best single destination instead.

With more destinations, constraints and exercise costs, the same idea becomes a decision
problem:

- At each point where a decision can be made, list the actions available.
- For each action, compute the value of the state it leads to under the best later decisions.
- Choose the action with the highest value.
- Work backwards from the end of the horizon, or simulate forward and approximate the decisions
  that will be taken later.

A **binomial tree** does this on a small grid of possible prices or outcomes. Starting at the
end, each node takes the better of exercising and continuing. In a financial option, the
continuation values are weighted using risk-neutral probabilities derived from a no-arbitrage
condition. In a physical decision problem, the analyst must decide whether risk-neutral or
real-world (or otherwise risk-adjusted) probabilities are appropriate, and must include the
exercise costs and constraints. A **Monte Carlo simulation** can represent many correlated
prices, voyage times and operational states, but choosing the best action at each simulated
node is harder; methods such as least-squares Monte Carlo approximate the continuation value.
The computational method does not remove the need to state what the uncertainties are, how
they are distributed and what the decision-maker knows at each point.

## Where the analogy can mislead

The options language is useful, but several differences matter.

**The underlying is a margin, not a quoted asset.** The value of diverting depends on the
difference between two netbacks. That spread can be negative and can change because freight,
fuel, quality or terminal availability changes, not only because a gas price moves. Two
destinations may be highly correlated in flat price and still have a volatile spread.

**The decision is constrained.** A ship cannot exercise at any instant, in any quantity, at a
known cost. It needs a terminal that will accept it, a route it can sail, a charterparty that
permits the change and a delivery window that still works. Constraints reduce the value of a
right and can make an apparently valuable option impossible to use.

**Exercise can be partial and path-dependent.** The value of a ship's next choice depends on
where it ends up and when. A decision that looks good in isolation may leave the ship badly
positioned for the following cargo. The value has to be assessed as part of a voyage and a
portfolio, not as a standalone spread.

**The probabilities are inputs.** In a financial option price, probabilities are implied by
tradable prices and the no-arbitrage argument. In a physical decision model, they are usually
scenario weights, forecasts or assumptions. The value of the option is only as meaningful as
those inputs. A model can show that flexibility is valuable without claiming to know the
probability of a particular winter.

**The option has to be owned.** A buyer may have a destination right, a seller may retain it,
or a charterer may control the ship. If the party who can make the choice is not the party who
receives the benefit, the right may be exercised in a way that does not maximise the cargo's
value. Contracts allocate the right and the benefit, sometimes separately. Trading the
commodity and trading the flexibility are not always the same transaction.

**Flexibility is not free.** A seller who grants a destination option may charge for it
through a lower base price, a wider range of acceptable outcomes or a share of the benefit.
The buyer must compare the value of the right with what it costs. More flexibility can also
mean more obligations to be ready for, more terminal arrangements and more operational risk.

Volatility is therefore not simply "good for options" in a physical portfolio. It raises the
value of a right to switch if the holder can exercise it, but it also raises the risk of the
cargo and the cost of being able to respond. The right question is which decisions become
available, to whom, at what cost and with what information.

## What the app measures

The core model in this repository has a ship with a cargo, a set of reachable destinations and
a market whose future is uncertain. At a decision point it can choose a destination and a way
of handling boil-off. The value of a state is the best action's cost plus the discounted,
probability-weighted value of the states that follow. Because the action is chosen before the
branches resolve, a price revealed later cannot change the choice made earlier.

The app reports two things under the label of optionality. **Flexible value** is the value of
being able to choose among the destinations and handling policies available. **Committed
value** is the best value obtainable if the network is restricted to one destination. Their
difference is the model's option value: the gain from destination flexibility relative to the
best single-hub commitment. After an uncertain branch is revealed, there is no remaining
destination uncertainty in that model, so the flexibility gap is zero even though the operator
still chooses a hub. The model also reports a separate counterfactual for the value of cargo
that has boiled off; that is a replacement-value measure, not an option value.

This is a real-option calculation in a deliberately small model. The scenario weights are
inputs, not forecasts, and the model does not enforce no-arbitrage relationships beyond
positive discount factors and weights that sum to one. It is not a Black–Scholes price, an
option premium or a valuation suitable for accounting or trading. Its purpose is to make the
link between information, constraints and flexibility visible and testable. The [valuation
chapter](../technical/valuation.md) gives the implementation, and [the model](../reference/model.md)
states its assumptions.
