# Trade book, valuation and audit

The **Trade book** is the archive of what the desk has done. The **advisory valuation** is a
model estimate of what an available cargo might be worth. They sit in different places, use
different inputs and answer different questions. Keeping them apart is a feature of the app,
not a presentation choice.

## Trade book

The Trade book is grouped by the kind of record, so that a reservation is not confused with a
contract and a contract is not confused with the delivery that fulfils it. While the feed is
live it shows:

- **risk limits** over reservations and commitments, with the utilisation of each limit;
- **cargo commitments**, showing whether each cargo is uncommitted, reserved or committed;
- **agreements** recorded by the feed, with the agreed price and quantity basis, confirmation
  state and delivery terms;
- **contracts and obligations**, grouped by kind: volume contracts, route-locked voyages and
  spot cargoes, with their clauses, prices, fixture charges, windows and title transfer;
- **obligations** arising from the contracts, including what energy or cargo must be delivered
  and by when;
- **history and audit**, an ordered record of commercial events and instructions with their
  simulation timestamps and outcomes.

The groups tell a story in sequence. An offer is accepted and becomes a contract; a cargo is
nominated to it; the simulation records an agreement or confirmation; physical delivery
fulfils the nomination; a ledger entry reflects a fulfilled obligation. At each step the app
distinguishes an instruction from a recorded outcome. Rejected instructions remain in the
history with their reason. An expired offer or bid remains visible as history but without a
current amount, so the record shows that it existed without pretending it can still be acted
on.

When the feed is not live, the Trade book continues to show the shape of the records but
withholds money amounts. It is a view of a stale snapshot, not a fresh statement of the
position. The [time chapter](time.md) explains why the app does this. Risk limits and
commitment states are still useful to read while stale, but they should not be used to decide
that a new trade fits.

## Advisory valuation

The advisory valuation appears inside the cargo workspace, below the firm bids, diversion
rights and contract coverage. It is produced by a separate process that calls the repository's
Rust calculation core. It never runs inside the commercial authority. A valuation cannot accept
a bid, change a destination, cover an obligation or appear in a scenario result.

The section shows the assumptions it used and their provenance, a range for the estimate and
two measures that are easy to confuse with market prices:

- **flexible value and committed value**. The flexible value is the best value the model can
  obtain using the destinations and cargo-handling choices available to the cargo. The
  committed value is the best value when the model is restricted to one destination. Their
  difference is the model's flexibility gap, the value of being able to choose among
  destinations. It is not an option premium, because the model is not a financial option
  pricing model and its probabilities and prices are inputs rather than market-calibrated
  prices.
- **marginal boil-off value**. This is a replacement-value comparison. The model restores the
  material that was aboard at departure, values both that cargo and the current cargo under the
  same information and remaining choices, and reports the difference. It is not an additive
  cost forecast or a price per tonne of boil-off. If no material has been lost, the difference
  is zero.

The assumptions can be changed in the valuation section to see how the estimate responds. The
forward price, fuel price, discount factor, sea temperature and other model controls belong to
the advisory calculation only. Changing them does not change the simulated market, the bids,
the fuel actually consumed or the commercial result. The model also reports a break-even view
and a range so that a single point estimate is not mistaken for certainty.

The valuation is deliberately small. It models one cargo, a voyage and a set of destination
and handling choices. It does not model the liquefaction plant, the whole fleet, credit,
tax, financing or the contracts in the Position tab. If you want to know what a contract costs
or earns, use the scenario result. If you want to understand why the destination choice has
value, use the valuation and read its assumptions.

## History and audit

The history is the authoritative story of what was attempted. Each instruction has an
identifier, a type, its parameters, a simulation time and an outcome. A rejected command shows
its block code and a readable reason. A duplicate submission of the same identifier is
recognised and does not repeat the effect. A successful command is not the same as a completed
obligation, and the history shows the later delivery or confirmation events separately.

This record is useful when a result surprises you. Start with the instruction that was
submitted, then follow the contract or nomination it affected, then look for the physical
event that changed its state. The order is usually more informative than the current totals.
The [commercial authority](../technical/commercial.md) chapter describes the rules the history
is enforcing.

## The boundary in one sentence

The Trade book records what is committed and what happened; the valuation suggests what a
cargo could be worth under stated assumptions; the scenario comparison reports what recorded
decisions produced under a stated future. None of them is interchangeable with the others, and
a number moving in one does not change the others.
