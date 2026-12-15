# States, blockers and glossary

This chapter is a lookup for terms and states used throughout the app. It describes what they
mean in the interface. The [normative specifications](../reference/commercial-model.md) give
the complete rules.

## Cargo and instrument terms

**Available cargo.** A cargo that the simulated feed is currently offering for a commercial
action. A cargo under way with no current bid or open right may still exist but not be
available in the market.

**Cargo revision.** A version number for a cargo record. If the cargo changes, its revision
changes. An instruction refers to the revision it was prepared against, so an instruction
based on an old revision cannot silently act on a different cargo.

**Contract kind.** One of the three instruments: a *volume contract* fixes energy and policies
over a period; a *route-locked voyage* fixes a vessel and an A-to-B route over a laycan; a
*spot cargo* fixes a named cargo. The kind determines what the contract can cover and what a
nomination to it must satisfy.

**Policy.** The origin or destination clause of a volume contract. It names the allowed ports
and, if there is more than one, the party who chooses among them. The choice may belong to the
house or the counterparty. A policy is explicit; it never means "any port".

**Nomination.** The link between one cargo and one contract in a role. A cargo may have a
source, movement and delivery nomination at once, each to a different contract. A nomination
does not change a ship; it records that a cargo is performing a contract whose terms the
physical plan already satisfies.

**Source, movement and delivery roles.** A *source* nomination performs a supply contract, a
*movement* nomination performs a route-locked voyage and a *delivery* nomination performs a
demand contract and reserves the cargo's saleable energy for it.

**Open flexibility.** A choice that the desk still has under a policy or a diversion right.
Open does not mean free: exercising it may require a nomination, a diversion, a payment or the
counterparty's acceptance.

**Impaired nomination.** A live nomination that can no longer be performed because the cargo,
vessel, route, window or physical plan changed. It keeps its capacity until it is released or
replaced, and is listed as needing attention.

**Diversion.** A change of destination after a cargo has been loaded, made under a right that
already exists for that cargo. A request is not effective until the simulation records that it
has been accepted and the route has changed.

**Spot sale confirmation.** The acceptance of a firm bid that creates a spot contract and its
delivery nomination together. It is one commercial act with several records, not three
independent actions.

**Simulated contract contribution.** The bounded money result in a scenario comparison. It
combines fulfilled term sales and supply at their contract prices, confirmed spot sale value,
voyage fixture charges and diversion charges. It excludes cash, margin, credit, tax and
discounting. Unfulfilled obligations are reported as breaches, not priced as penalties.

## Common states

Records move through clearly named states; not every state applies to every record.

**Bid:** current, expired, withdrawn or superseded. Only a current bid can be accepted. Older
versions remain in history without amounts.

**Offer:** open and acceptable, or expired, withdrawn or otherwise unavailable. Accepting an
offer creates a contract only if the offer version is still valid.

**Instruction:** submitted, then accepted or rejected, or still waiting for the simulation to
process it. A repeated instruction with the same identifier returns the first result and does
not create a duplicate effect.

**Contract:** active while it can still be performed, then fulfilled when its obligations are
met, or ended under its terms if it cannot be. A contract with an unfulfilled obligation is
visible as needing attention rather than silently disappearing.

**Nomination:** active while it is performing, fulfilled when physical delivery evidence has
been recognised, released when the desk gives up its claim, expired when its window has passed
without performance, or impaired when it can no longer be performed. Fulfilment is the only
state established by physical delivery. Acceptance alone does not fulfil it.

**Agreement / confirmation:** the record the simulation makes when a commercial agreement is
formed or its documentary conditions are satisfied. It is distinct from the instruction that
requested it and from physical delivery.

## Why an action is blocked

The interface states a reason next to a disabled action. The common cases are:

- **Feed not live.** The displayed knowledge is stale, so the action is blocked until a live
  snapshot arrives.
- **Expired, withdrawn or superseded.** The bid, offer, right or window the action depends on
  is no longer current. A new version may exist; the old one cannot be used.
- **Origin or destination not allowed.** The cargo's load or discharge port is outside the
  contract's policy. The policy is shown on the contract and on the offer.
- **Voyage vessel mismatch.** A route-locked voyage names a vessel or ports that do not match
  the cargo's physical plan.
- **Destination not planned.** The contract allows the destination, but the cargo is not
  actually planned to go there. Make the destination true through a permitted diversion first.
- **Quantity exceeded.** The whole cargo would take the contract beyond its energy or tolerance
  after the nominations already recorded.
- **Role occupied.** The cargo already has a live nomination in that role. Release it before
  making another.
- **Role mismatch.** The contract does not accept that role, for example a delivery nomination
  to a supply contract or a source nomination to a route-locked voyage.
- **Contract-locked diversion.** A live nomination fixes the destination or route, so the
  requested diversion would breach it. Release the nomination first if that is permitted.
- **Window or deadline passed.** The contract, offer, bid or diversion right is outside its
  permitted simulation time.

A blocked action is not a suggestion to find another route through the interface. The
authority rechecks every instruction when it is submitted, so a control that was enabled a
moment earlier can still be rejected if the state changed.

## Reading the numbers

All prices and values are in US dollars unless stated otherwise. Energy is shown in GJ or
MMBtu; the interface labels the unit and does not silently convert between them. A price per
GJ and a total value are different quantities, and a value for a whole cargo is not a price per
unit unless the quantity is shown.

Amounts disappear when the feed is stale. That is a deliberate refusal to present an old
number as current knowledge, not missing data. Advisory estimates and scenario results have
their own labels and limits; the [valuation](records.md#advisory-valuation) and
[scenario](scenarios.md) chapters explain them.

## Deliberate limits

The app does not model partial cargoes, splitting a cargo across two delivery contracts,
negotiation of new terms, rival trading houses, a secondary market in contracts, physical
weather routing, demurrage or laytime accounting, cash balances, margin calls, tax, financing or
discounting of project cash flows. A branch is not saved outside the browser session. The
scenario ledger is a bounded simulation result, not a set of accounts. The advisory valuation
is an estimate under stated assumptions, not a market price. These limits are described where
they become relevant in the technical part.

## Glossary of LNG terms

**Boil-off gas (BOG).** Vapour produced when heat enters a cryogenic cargo. It can be burned,
reliquefied, held or, abnormally, vented.

**Calorific value.** Energy released per unit quantity of gas when burned. It determines how
much energy a cargo contains and how it burns in a network.

**DES (delivered ex ship).** A sale in which the seller delivers the cargo at the discharge
terminal, bearing the voyage up to that point. The opposite end of the delivery arrangement is
FOB.

**FOB (free on board).** A sale in which the cargo is delivered alongside the ship at the
loading terminal. The buyer arranges and bears the voyage after that point.

**Laycan.** The earliest and latest dates within which a ship must be ready to load under a
voyage fixture. A laycan is a window, not a single appointment.

**MMBtu.** One million British thermal units, about 1.055 GJ. A common unit for gas and LNG
prices.

**Netback.** A destination value converted back to an earlier point by deducting transport,
losses, fees and other costs. It is the value of a cargo if sold at that destination.

**Nomination (shipping).** In industry usage, the notice and selection of a vessel, cargo or
delivery under a contract. In this app it has the narrower meaning of the link between one
cargo and one contract role.

**Regasification.** Warming LNG back into gas at a receiving terminal for send-out.

**Strike.** The fixed price at which an option may be exercised.

**Wobbe index.** A measure combining calorific value and relative density that indicates
whether a gas can be used interchangeably in a given burner or network.
