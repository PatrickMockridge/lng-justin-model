# Introduction

Liquefied natural gas is a physical transformation that makes gas movable. That transformation
changes almost everything about how the resulting commodity is bought, shipped and priced. A
cargo is a cold, boiling, energy-dense mixture; it has to be carried in a specially built ship,
delivered within a window and measured by energy rather than by volume. The value of a cargo
depends not only on what is in its tanks but on where the ship is, what it is allowed to do
next, and when the information needed to decide becomes available.

A trading desk becomes interesting at exactly that point. It can own obligations to supply or
take energy, control or hire ships, and hold rights to redirect them. Those rights have value
because the future is uncertain and because a decision made after the uncertainty resolves can
be better than one made before it. Contracts describe which party owns that decision.
Nominations turn the commercial book into instructions for physical cargoes.

This book explains that chain from the material to the model. It has three parts.

**LNG and its markets** starts with the physical and industrial facts: what LNG is, why making
it is different from producing ordinary gas, what the ships do, how the commodity is traded,
how it is priced, and what an option is. The final chapter of that part connects options to
physical flexibility and is explicit about where the analogy stops.

**Using the app** is the operator's manual for the simulated cargo desk published with this
repository. It describes the map, the clock, the market, the contract book, nominations,
scenarios and the records the desk leaves behind.

**How it works** is the technical account for someone reading, changing or auditing the code.
It follows the runtime boundaries and then each model in turn, and it ends with the project's
normative specifications. Those specifications remain the source of truth for required
behaviour; the preceding chapters explain why they say what they say.

## What this is, and is not

The app uses simulated vessels, cargoes, prices, counterparties and contracts. Its routes are
drawn for the exercise and are not for navigation. Its prices and valuation inputs are
illustrative and have not been calibrated to a market, a ship or a terminal. A scenario result
is the arithmetic consequence of a stated scenario and a player's decisions, not a forecast.
The value the model calls option value is an internal measure of flexibility under the model's
inputs, not an option premium or a price at which a right could be bought or sold.

Nothing here is trading, investment, legal or tax advice, and nothing in the description of
LNG operations is an operating or safety manual. Real cargo operations are governed by
terminal rules, vessel and charterparty terms, classification and safety requirements and
applicable regulation.

[Open the simulated desk](../) to follow the examples in the manual.
