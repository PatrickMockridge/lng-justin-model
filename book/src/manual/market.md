# Cargo market

The **Cargo market** is the board of cargoes with something to sell or a destination still to
choose. It is a list of opportunities, not an exchange. Each card represents a cargo carried
by a vessel and summarises the voyage, the cargo's state and the firm bids attached to it.
Search by vessel, port, IMO number or canal, and sort by the deadline that matters to you. The
order changes the list, not the simulation.

Selecting a cargo opens its workspace in the side panel and fits its route on the map. The
board stays where it was, so you can compare the next cargo without losing the map context.
The workspace is organised around a question: what is this cargo, what can be done with it,
and what has actually been offered or agreed?

## What is in the workspace

**Cargo and terms** are the feed's facts: the cargo's energy, its load and planned discharge
ports, its vessel, its state and any quality or delivery terms the simulation supplies. These
are not editable. If a value is missing, the workspace says so rather than filling it with an
assumption.

**Voyage context** shows where the vessel is and what it is doing next. The route on the map
and the next port in the panel are the physical side of the cargo. A bid or diversion can only
be effective if the vessel can actually perform it.

**Firm bids** are offers that can be accepted under the stated process. Each bid has a buyer,
destination, price and unit, quantity basis, delivery terms, conditions, total value if the
cargo matches, a validity time and a status. Because bids are versioned, a bid you reviewed is
not silently replaced by a later one with the same label. If it expires, is withdrawn or is
superseded, the earlier version remains in the workspace's history without an amount, so you
can see that it existed and why it can no longer be used.

**Reference observations** are indicative market information, clearly labelled as such. They
help you interpret the market but are not bids. There is no button to accept one. This is the
most important distinction on the board: a reference observation can inform a decision, while a
firm bid defines a transaction that the simulation will recognise if you confirm it.

**Diversion rights**, when the cargo has them, list the eligible alternative destinations, the
charge for changing to each, the deadline, who must accept the change and whether the
operational side has agreed. The right belongs to this cargo at this point in its voyage. It
is not a general permission to send any ship anywhere.

**Contract coverage** shows the source, movement and delivery contracts to which this cargo
could be or is nominated, together with their allowances and blockers. It is explained in the
[position chapter](position.md), because nominations are where the cargo meets the contract
book.

**Advisory valuation** sits at the bottom of the workspace in its own section. It contains the
assumptions the operator can change, the provenance of the calculation, the resulting range
and the separate measures the model reports. Nothing in that section changes a bid, a
diversion, a contract or a result. The [records chapter](records.md#advisory-valuation)
explains how to read it.

## Selling a cargo

A sale is made by accepting a firm bid, not by editing a price. The **Review sale…** button
opens a review sheet for the bid you have chosen. The sheet restates the exact bid version, the
cargo and its revision, the price and unit, the destination, the quantity basis, the limits
that apply and what submission will do. Read it as the deal you are about to make.

Submitting the sheet sends an instruction. The instruction can be accepted, rejected or remain
unresolved. Acceptance records an agreement or a sale in the commercial state; it does not by
itself prove that the cargo has been delivered. Confirmation, a signed contract and eventual
delivery are recorded by the simulation when their conditions are met. The app deliberately
does not show a success message that outruns the record.

A confirmed spot sale creates a spot contract for that named cargo and its destination and a
delivery nomination connecting the two. You do not create those separately. If the cargo is
not eligible, or the bid has expired or been superseded, the authority rejects the instruction
and says why. If a live contract already covers the cargo's delivery, a second sale cannot
quietly take the same energy.

The amount of a sale is shown in the records while the feed is live. If the feed becomes
stale, the workspace withholds it and blocks another submission. The instruction the
simulation already accepted is not erased by a later display failure.

## Diverting a cargo

A diversion changes where an already-loaded cargo is going. The right to request one comes
from the cargo and its terms: the workspace lists the destinations that are currently
eligible. Select one and choose **Review diversion…**. The sheet shows the destination, the
charge, the deadline and the operational acceptance terms, along with what the change will do
to the cargo's destination and its remaining optionality.

Submitting the review is a request, not proof that the ship has turned. The simulation records
whether the diversion was accepted and effective. Only an effective diversion changes the
planned destination and closes the alternatives it replaces. An instruction that has been
submitted but not yet effective leaves the physical plan alone.

Two kinds of constraint commonly stop a diversion:

- the right has expired, the destination is not in the eligible set or the charge is not
  accepted;
- a live contract nomination fixes the destination or the route, so changing it would break a
  commitment the desk has already made.

The second case is not a bug in the diversion mechanism. A route-locked voyage or a delivery
nomination can promise a particular discharge. Allowing a diversion would silently create a
breach. Release the nomination first if the contract permits it, then request the diversion if
the right is still open. The record shows both the block and the release, so the sequence is
visible.

A flexible sale clause does not itself move a ship. If a contract allows you to choose a
destination from a set, the chosen destination must already be the cargo's physical plan
before you can nominate it. Make the destination true through a permitted diversion, then make
the nomination. This preserves one physical authority: the ship follows one plan, and the
commercial records refer to it rather than creating a second one.

## Working at the edge of the board

The cargo market contains more than the deals that are currently attractive. It also shows what
cannot yet be done and why. A greyed button with a reason is information: the bid has expired,
the cargo is already committed, the feed is stale, the destination is not planned or a contract
blocks the change. Open the review sheet or read the blocker before looking for a workaround.
The app does not offer one that bypasses the rule.

If you are unsure whether a cargo is a good sale, the advisory valuation can help you frame the
question. It cannot answer it for you, and its result will not be accepted in place of a bid.
The next chapter moves from individual cargoes to the obligations and rights that connect
several of them over time.
