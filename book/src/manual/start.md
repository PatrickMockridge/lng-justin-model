# Starting a session

The app is a simulated cargo desk. It runs entirely in the browser and needs no account. A
worker holds the simulation, its clock, the commercial records and any branches you create;
the page displays snapshots from it and sends instructions back. Reloading the page starts a
new simulation from the beginning. Nothing in a session is saved for you.

Open the [simulated desk](../) at the root of the site. The layout has a top bar, a side panel
and a map. The top bar carries the simulation state and clock. The side panel carries the work
queue and four tabs: **Cargo market**, **Position**, **Trade book** and **Fleet**. The map stays
visible while you work in the panel. Selecting a ship or cargo on one does not have to discard
your place in the other.

## What the screen is telling you

Three kinds of information are deliberately kept apart.

**Feed facts** are supplied by the simulation: vessels and their positions, cargoes, ports,
firm bids, counterparty offers, diversion rights and scenario events. A fact is true for the
snapshot in which it appears. A later snapshot can replace it.

**Your records** are the result of instructions you have submitted: acceptances, nominations,
diverted destinations, sale confirmations and the authority's responses. An instruction is an
attempt. A record of agreement or delivery appears only when the simulation has processed it.

**Advisory valuation** is a model estimate shown in its own part of the cargo workspace. It
uses assumptions you can inspect, and it is not a bid, a contract, a price you can trade at or
a result counted in the simulation. Changing its inputs changes the estimate and nothing else.

The detailed rules for these boundaries are in the [fleet UI contract](../reference/fleet-ui-contract.md).
For operating the desk, the practical test is simple: if a number is described as advisory, the
desk cannot act on it. If it is a firm bid or an offer, the desk can review it, but it still
has to be accepted through the proper action before it becomes a commitment.

## Time and connection

The simulation moves in simulation time, not wall-clock time. A **Resume** button runs the
clock; **Pause** stops it. The speed selector changes how much simulation time passes for each
second of real time. Pausing freezes vessels, bids, deadlines and commercial processing
together. It does not freeze your ability to read the screen or open a review sheet.

The feed pill shows whether the page currently has a live connection to the simulation. If the
feed stops being live, the app keeps showing the last accepted snapshot but marks it stale.
Amounts are withheld and actions that would change commercial state are blocked. This prevents
a decision from being taken against knowledge that may already be out of date. The recorded
state is not rewritten merely because the display is stale; when the feed becomes live again,
a complete new snapshot is shown.

On first load the map and the feed start independently. Vessels and the simulation can appear
before the land and canal geometry has finished loading. If geometry is slow, the vessels still
move and remain selectable. If the map cannot use WebGL, or loses it, a canvas rendering of the
same fleet and routes takes over. The [map chapter](map.md) explains what stays the same in
that mode.

## A first pass through the desk

A useful first session is short.

1. Let the clock run for a few ticks and watch a vessel move. Select it on the map or in the
   cargo board to see its route and next port.
2. Open the **Cargo market** and select a cargo that has a firm bid. Review the bid without
   confirming it. Read what the review sheet says will happen if you do.
3. Open **Position**. Accept a counterparty offer for a volume sale or a route-locked voyage,
   then use the cargo workspace to nominate a cargo to it. Look for a refusal when the cargo's
   port does not satisfy the clause.
4. Advance the simulation to a checkpoint on the **Position** tab. Branch to a different future
   and compare the runs without treating either as a forecast.
5. Open **Trade book** to see the records your decisions produced and any instructions that
   were rejected.

You do not need to complete every step to learn from one. Each screen names the state it is in
and, where an action is blocked, the reason. The [reference](reference.md) lists the common
blockers and the terms used throughout the app.

## The limits of the session

The simulation starts with a fixed scenario and set of counterparties. You can accept offers
that exist and trade under their clauses; you cannot negotiate new terms, create a buyer or
change a vessel's capabilities. The market does not react to your trades by moving its prices.
The clock cannot be rewound within a run, although a branch can replay the same history from
the start and take a different path from a checkpoint. Branches are kept in memory for the
session and disappear on reload.

These limits are intentional. They keep the exercise focused on choosing among the rights and
obligations the desk actually has. The [scenario chapter](scenarios.md) explains branching and
how to read a comparison.
