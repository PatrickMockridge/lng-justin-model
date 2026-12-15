# Position

The **Position** tab is the trading-house book. Its business is not to list cargoes but to set
out what the desk has committed to and what freedom it still has. It separates three kinds of
instrument because they fix different things. A volume contract fixes energy over a period and
leaves choices within stated origin and destination clauses. A route-locked voyage fixes a
ship and a journey. A spot cargo fixes a particular cargo and its origin. Mixing them into one
list of "deals" would obscure exactly the differences that make one useful for covering
another.

At the top of the tab, the position strip summarises the book: demand and supply energy that is
covered, route-locked voyages, choices that remain open and obligations that need attention.
Below it is the counterparty offer inbox, followed by the three instrument sections. The
scenario controls are also on this tab and are described in the [next chapter](scenarios.md).

## The three instruments

### Volume contracts

A volume contract supplies or takes a quantity of energy over a period. Its headline is the
energy and the period, not a ship. Its terms include two clauses:

- **origin**, meaning the load port or set of ports from which the energy may come;
- **destination**, meaning the discharge port or set of ports to which it may be delivered.

Each clause says whether the port is fixed or chosen from an explicit set, and, if there is a
choice, who may make it: the desk or the counterparty. A clause that names one port has no
chooser because there is nothing to choose. There is no implicit "any port". The allowed set
is part of the record, so a nomination can be checked against it without guessing.

A volume contract can be covered by several cargoes. Each eligible cargo is nominated to the
contract in the appropriate role, up to the contract's energy and tolerance. The contract does
not own a particular ship and does not by itself entitle the desk to move one.

### Route-locked voyages

A route-locked voyage fixes a vessel and a route from port A to port B over a laycan, the
window in which the ship must be ready to load. It buys and sells no energy by itself. It
constrains a cargo: the cargo assigned to it must be loaded at A and discharged at B, and it
must be carried by that vessel. The counterparty usually provides the fixture charge, which
is a cost of performing the voyage rather than a price for the energy.

This is the instrument that removes destination flexibility. A cargo can be subject to a term
supply contract, a route-locked voyage and a term sale at the same time. The volume contracts
say what energy may come from where and go to where. The voyage says which ship will carry it
and locks the two ends. Nominating the cargo to all three roles is the normal integrated
position; it is not a double sale.

### Spot cargoes

A spot cargo is a named cargo, with a fixed origin and a fixed energy quantity. Its
destination is chosen once through the firm-bid flow described in the [market
chapter](market.md). When a bid is confirmed, the sale creates a spot contract and its delivery
nomination together. The spot section of the Position tab shows the resulting cargo and, while
the cargo is still being offered, the destination that a bid would select. A spot cargo is not
a volume commitment; it is one physical parcel and it cannot be split between two delivery
contracts in this model.

## Offers

Counterparty offers appear in the inbox at the top of the tab. An offer is a proposal for a
term supply contract, a term sale contract or a route-locked voyage. It is a feed fact with an
expiry, not a bid the desk has made. The review sheet shows its clauses: what is fixed, what
is flexible, who chooses and what accepting it will create.

Accepting an offer is not a negotiation. The terms are as stated. Acceptance creates a contract
with the kind, policies, window, quantities and price terms of the offer version you reviewed.
If the offer has expired, been withdrawn or been replaced, the authority rejects the
acceptance rather than using the terms of an earlier version. The offer and the resulting
contract remain linked in the records.

Some offers give the counterparty the choice of origin or destination within a set. That
choice is resolved by the counterparty's standing rule and recorded as a nomination when the
simulation makes it. You do not get to select the port merely because your cargo would prefer
it. Read the chooser on each clause before deciding whether the contract covers the position
you want to build.

## Nominations

A **nomination** is the only link between a cargo and a contract. It has a role:

- **source** performs a supply contract, putting a cargo forward as energy received under that
  contract;
- **movement** performs a route-locked voyage, assigning a cargo to the fixed vessel and route;
- **delivery** performs a demand contract, committing the cargo's saleable energy to that
  buyer and destination.

One cargo can hold all three roles at once. That is how the desk expresses a cargo bought on a
term supply deal, carried on a fixture and sold on a term sale. A single cargo cannot hold two
live nominations in the same role, and a whole cargo cannot be split across two delivery
contracts. Partial cargoes are outside this model.

Nominations are made from the **Contract coverage** section of the cargo workspace. It shows,
for each role, the contracts that could take this cargo, their allowances, the energy they
still require and the blockers that would prevent a nomination. Choose a contract and confirm.
The table is a guide, not the authority: every submission is checked again against the current
record. A contract may have many live nominations where its quantity allows. Its remaining
quantity is derived from the live nominations, not stored and decremented, so releasing one
restores the capacity without a separate "undo".

### What a nomination checks

A nomination can be accepted only if the cargo and the contract agree on several things:

- the cargo's origin lies within the contract's origin policy;
- its destination is within the destination policy and is already the cargo's planned
  destination;
- a route-locked voyage uses the vessel and ports it names;
- the nomination falls within the contract's performance window;
- a whole-cargo delivery fits the energy remaining within the contract's tolerance;
- the role is free on that cargo.

The destination rule often surprises new users. A flexible contract does not let a nomination
teleport a cargo. If the contract allows destination B but the ship is planned to A, you must
first make B true through an effective diversion, if the cargo has the right to divert there.
Only then can you nominate the cargo for delivery at B. The same principle applies to a
counterparty's choice: it is recorded as a nomination after the physical plan permits it, not
as a command that changes the ship.

A nomination is live until it is fulfilled, released or found to be impossible. A destination
nomination at port B blocks a later diversion away from B. A live movement nomination on a
route-locked voyage also blocks a destination other than its discharge port. If you want to
change course, release the nomination first, provided the contract allows release, and then
request the diversion. The block is recorded while it exists, so a breach cannot be hidden by
releasing and pretending it never happened.

### When a nomination becomes impaired

The physical plan can change after a nomination is made. A diversion, a delay or a revision
to a cargo can make a live nomination impossible. The authority does not quietly cancel it or
return its capacity to the market. The nomination becomes **impaired** and keeps its claim on
the contract until you resolve it, either by making a new nomination that satisfies the terms
or by releasing it. The reason is shown with the record.

This is a deliberately conservative rule. In a real book, an unrecognised breach does not free
capacity for someone else to use; it is a problem to be managed. Impaired nominations therefore
appear among the obligations needing attention and count in the position until released or
fulfilled. Releasing an impaired nomination is a recorded decision, not a reset button.

### Fulfilment

A nomination becomes fulfilled only when the simulation records physical delivery evidence:
the cargo has been discharged at the agreed port and the delivered energy has been recognised.
The authority checks the evidence against the contract and nomination and records the event
once. Submitting a nomination, seeing it accepted or watching the ship arrive are not
fulfilment by themselves. The [commercial authority](../technical/commercial.md) explains the
transition rules and why they are enforced in one place.

## Reading the position

The position strip is a summary, not a score. Demand cover and supply cover tell you how much
contracted energy has cargo assigned; a high number is not automatically good if the cargoes
are expensive or the contracts cannot be performed. Open choices tell you what flexibility
remains, not what it is worth. Obligations needing attention are the items that will become
breaches if nothing changes. The scenario comparison values the book under a stated future,
which is a different question from whether the book is prudent.

The [scenario chapter](scenarios.md) explains how to test the book against different futures.
The [trade book chapter](records.md) shows where accepted offers, contracts, nominations and
their history are recorded after you leave this tab.
