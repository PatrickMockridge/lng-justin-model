# The commercial authority

The commercial authority is the part of the simulation that answers "what commitments exist,
and what may the desk do about them?" It does not draw the interface or decide what a cargo is
worth. It takes a command, a physical state and its own records, and produces a new record or
a reasoned refusal. The page may explain a refusal, but the authority is the only place where
it is decided.

The rules are split between a pure module, `app/sim/contracts.js`, and the stateful authority
in `app/sim/commercial.js` and `app/sim/portfolio.js`. The pure module answers questions about
contracts and nominations without knowing about clocks, ships or storage. The authority uses
those answers when processing commands and time events. Views import the same rules to disable
impossible actions, but a disabled control is a convenience; the authority checks every
submission again.

## Contracts are records, not processes

A contract is an immutable description of what was agreed. It has a kind, a side, a
counterparty, signed terms, a performance window and explicit policies for origin and
destination. Each policy names a set of allowed ports and, where the set has more than one
member, says whether the house or the counterparty chooses. A single-port policy has no chooser.

This explicitness is deliberate. A clause that says "any port" cannot be checked without
knowing what the model considers possible today; a named set can be checked from the record.
It also makes the allocation of the choice visible. A contract that allows the house to choose
among three destinations is a different commercial object from one that allows the same three
but gives the choice to the buyer.

There are three kinds, and they fix different units:

- A **volume contract** fixes energy over a period, with origin and destination policies. It
  can be covered by several whole cargoes and does not itself name a vessel.
- A **route-locked voyage** fixes a vessel, a loading port, a discharge port and a laycan. It
  supplies no energy by itself. It constrains the cargo that performs it.
- A **spot contract** fixes a named cargo, its origin and energy, and the destination confirmed
  through a firm bid. Confirmation of the bid creates the contract and its delivery nomination
  together.

A contract's remaining quantity is not a field that gets decremented. It is derived from the
live nominations attached to it. If a nomination is released, the derived quantity changes
because the set of live nominations changed. This removes a class of errors where a stored
balance and the records disagree after a failure or a replay.

## Nominations connect cargoes to contracts

A nomination has a cargo, a contract and a role. The role is one of:

- **source**, performing a supply contract;
- **movement**, performing a route-locked voyage;
- **delivery**, performing a demand contract and reserving the cargo's saleable energy.

One cargo may hold all three roles at once, each against a different contract. That is the
ordinary integrated position: bought under a term supply agreement, carried under a voyage
fixture and sold under a term sale agreement. One cargo may not hold two live nominations in
the same role, and a whole cargo may not be split between two delivery contracts. The model
does not represent partial cargoes, so a nomination consumes the whole cargo's energy for its
role rather than allocating a fraction of it.

The eligibility rules are pure functions. They check the cargo's origin and destination against
the contract's policies, the vessel and ports against a route-locked voyage, the energy against
the remaining contract quantity and tolerance, the simulation time against the window, and the
role against the contract's side and the cargo's existing nominations. A failure returns a
block code and a reason that the interface can show and the history can retain.

### The physical plan comes first

A nomination may use a destination only if the cargo is already planned to go there. This is
the rule that keeps the commercial and physical models from drifting apart. A flexible
destination clause tells the desk what it is allowed to choose; it does not give it the power
to change a ship. To nominate a cargo for delivery at port B, the desk must first have an
effective diversion to B, if the cargo has the right and the ship can perform it. Then the
nomination can point at the plan.

A live nomination also protects the plan. A delivery nomination at B blocks a diversion away
from B. A movement nomination on a route-locked voyage blocks any destination other than its
discharge port. The authority records the attempt and its block. To change course, the desk
must release the nomination if the contract permits release, and then request the diversion.
The release is itself recorded, so the history shows the order of events rather than presenting
a contradiction.

### Life after acceptance

A nomination is not a one-time check that can be forgotten. The simulation can later change a
cargo's revision, route or timing. If a live nomination can no longer be performed, it becomes
**impaired** rather than disappearing. Its capacity remains claimed until the desk resolves it
by making a valid replacement nomination or releasing it. This is conservative on purpose.
Quietly returning the capacity would let the desk cover the same contract energy twice or
behave as if a breach had never happened.

The states are `active`, `impaired`, `fulfilled`, `released` and `expired`. Fulfilment is not a
state the desk can set. The physical simulator produces delivery evidence — cargo, revision,
discharged port, delivered energy and time — and the authority matches it to a live nomination.
When the evidence satisfies the nomination, the authority fulfils it and records the resulting
delivery and ledger entry once. Replaying the same time event does not recognise it again.

## Commands and atomic changes

The desk changes state through a small set of commands: accept an offer, nominate a cargo,
release a nomination, submit a diversion, confirm a sale, advance to a checkpoint, fork a run
and switch a run, together with clock controls. Each command carries an identifier chosen by
the sender. The authority keeps the result of processed identifiers. A repeated command returns
the original result and does not repeat its effect.

This is an at-most-once rule for commercial effects, not just a UI debounce. The feed can
retry a message after a lost response; the authority will recognise it. The history keeps
rejected commands too, with their reason, so an invalid attempt is visible rather than erased.

Some commands change several records. The clearest is a confirmed spot sale: it creates a spot
contract, a delivery nomination and the link between them as one accepted command. It must not
be possible for the process to stop after creating the contract and before creating the
nomination, or to retry and create a second pair. The authority constructs the records as one
transition and records the result under the command identifier. Similar care applies to
counterparty destination choices and to the settlement of a delivery.

Offers and bids are feed-provided commercial facts with versions and expiry times. The
authority does not negotiate. Accepting an offer version creates the contract described by
that version if it is still open. Confirming a bid version creates a sale against that version
if it is still current. An expired, withdrawn or superseded version is rejected rather than
silently updated to a newer one.

## Risk, reservations and audit

Before an agreement or commitment is recorded, the authority checks the desk's risk limits
against the commitments and reservations that would result. A reservation holds capacity while
an instruction or agreement is pending; a commitment consumes it. Because the check is part of
the authority's transition, two commands submitted close together cannot both pass against the
same headroom.

The audit record is the ordered set of commercial events and command outcomes. It contains the
simulation time, the instruction identifier, the command or event type, the outcome and, for a
rejection, the reason. The records it refers to — contracts, nominations, deliveries, ledger
entries — are the state those events produced. A view can show a summary, but the history is
where to look when a summary is not enough.

When the feed is stale, the page withholds amounts and blocks new commands. The authority's
state does not change because a page lost its connection. If a command was accepted before the
loss, it remains accepted; if a command arrives after the state has moved past its deadline,
the authority evaluates it at the time it fixes for the command, not at the time the page was
last refreshed.

## What is outside the authority

The authority does not decide what a cargo is worth, calculate an option value, choose a spot
price or run the Rust core. It consumes prices and offers supplied by the scenario and applies
the desk's instructions to them. Its simulated ledger is bounded: it records fulfilled term
sales and supply at contract prices, confirmed spot value, fixture charges and diversion
charges. It does not hold cash, compute margin, tax or discounting, or turn an unfulfilled
obligation into a monetised penalty.

That restriction keeps the result attributable. If a scenario shows a contribution, it can be
traced to a fulfilled contract, a confirmed sale, a charge or a release in the records. The
[scenario chapter](scenarios.md) explains how those records are turned into a comparison, and
the [commercial model specification](../reference/commercial-model.md) states the full set of
rules and invariants.
