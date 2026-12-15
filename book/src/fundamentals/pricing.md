# How a cargo is priced

LNG is priced per unit of energy, but there is no single price that applies everywhere. A
contract picks an index or a fixed number, adds or subtracts terms for the particular deal, and
specifies when and how the result is applied. The price of a physical cargo is then built from
that contract price and the cost of getting the energy to the place where it is valued.

This chapter describes the main ways prices are expressed and how a destination price is
converted into a value at the loading point. It deliberately stops short of saying what a cargo
is "really" worth. That depends on what can be done with it next, which is the subject of the
following chapter.

## Indexed and fixed prices

A long-term LNG price is often linked to the price of another commodity. The two most common
references are crude oil and a gas trading hub.

An **oil-linked** formula makes the LNG price a function of a crude benchmark such as Brent.
A simplified version is:

```text
p_LNG = a × Brent + c
```

Here `p_LNG` is in dollars per GJ, `Brent` is the benchmark in dollars per barrel, and the
contract fixes the coefficient `a` and constant `c`. In an actual contract, `a` is usually
written as a percentage or slope and includes a conversion convention between the barrel quote
and the energy price. The arithmetic is done in the units the contract specifies; the
coefficient is not a physical energy conversion.

For example, suppose a contract sets `a = 0.15` dollars per GJ for each dollar per barrel and
`c = 1.00` dollars per GJ. At Brent of 80 dollars per barrel the formula gives
`0.15 × 80 + 1 = 13` dollars per GJ. The numbers are illustrative. The structure is the point:
the buyer and seller share exposure to a benchmark that neither of them sets directly.

A **hub-linked** formula uses a gas price at a trading hub, such as TTF in the Netherlands or
Henry Hub in the United States, and adds a fixed or formula-driven amount for liquefaction,
transport or the delivered service. The result may be expressed at a different location and
time from the hub quote, so a basis adjustment is needed. A **fixed-price** deal replaces the
formula with a number. A portfolio may contain all of these, and a single contract may blend
benchmarks or include collars and other limits on the formula's range.

The choice of index allocates risk. An oil-linked seller receives a price tied to crude; a
buyer with gas sales tied to a hub takes the difference between the two. That difference, or
**basis**, can move independently of both outright prices. It is a risk in its own right, and a
trader who thinks only about the flat price has missed a large part of the exposure.

## Why location, time and quality create a basis

Even at the same moment, two prices for LNG can differ for reasons that are not errors.

**Location.** A cargo delivered to a liquid market with many buyers and pipelines is worth more
than one delivered to an isolated terminal with few alternatives. The difference reflects the
cost and availability of transport and the value of access.

**Time.** Gas demand is seasonal and weather-dependent; storage and shipping capacity are
limited. A cargo for next winter is a different product from one for next week. Forward prices
and contracts reflect expected supply, demand and the cost of holding or moving energy between
periods. The forward curve is not a forecast of the spot price; it is where transactions and
quotes currently put the value of future delivery.

**Quality.** Calorific value, nitrogen and heavier components determine what a buyer can do
with the gas and whether its equipment can accept it. A high-energy cargo is not simply worth
more per tonne if it also requires blending; the value depends on the receiving system's
limits.

**Terms and credit.** A price with flexible delivery, long credit or a weak counterparty is not
equivalent to a cash price with firm delivery and a strong one. The quoted price is attached to
a bundle of obligations and rights. Comparing prices without comparing those terms is a common
way to mistake a bargain for a risk.

Market participants use published assessments such as the Japan–Korea Marker (JKM) for
delivered spot LNG in Northeast Asia, hub prices such as TTF and Henry Hub, and their own
transaction data. An assessment is an opinion about a market at a time, built from reported
trades, bids and offers under a methodology. It is not a promise that a cargo can be sold at
that number in the size and window you need.

## From a destination price to a netback

A **netback** works backwards from the value at a destination to the value of the cargo at an
earlier point. It deducts every cost and loss needed to get the energy there. The calculation
is simple in form and easy to get wrong in practice because the costs and the denominator
matter.

Consider an illustrative cargo:

- 100,000 GJ loaded at port A.
- 3,000 GJ are consumed or otherwise not delivered to the buyer, leaving 97,000 GJ
  deliverable at port B. This bundles propulsion fuel, boil-off not recovered and measurement
  differences into one figure for the example.
- The buyer at B pays 12 dollars per GJ for delivered energy, so revenue is
  `97,000 × 12 = 1,164,000` dollars.
- Canal, port and other voyage costs are 150,000 dollars. Bought fuel is assumed to be
  included in the energy figure for this simple case.

The netback per GJ loaded at A is:

```text
(97,000 × 12 − 150,000) / 100,000 = 10.14 dollars per GJ
```

The cargo would therefore need to cost less than about 10.14 dollars per GJ at A, before any
other costs or risks, for the route to B to break even. If the cost of the energy at A is 9
dollars per GJ, the gross margin on this calculation is about 1.14 dollars per GJ loaded. That
margin has to cover contract terms, credit risk, delays, the cost of the ship's next position
and the chance that the estimates are wrong.

Three features of the calculation deserve attention.

First, the denominator is the energy loaded, not the energy delivered. Fuel and losses reduce
the numerator and are spread over the original quantity. Using delivered energy as the
denominator would make the netback look higher by ignoring the energy that paid for the
voyage.

Second, the shipping cost is not only a freight invoice. If cargo is burned as fuel, the cost
appears as lost revenue as well as an operating decision. If bought fuel is used instead, it
appears as a cash cost. Comparing routes requires putting both on the same footing.

Third, the destination price must match the sale terms. A hub price may be for gas at a
different point in the network and a different delivery period. A delivered LNG price may be
net of regasification or include it. The netback is only meaningful when all its terms refer
to the same delivery.

A trader comparing several destinations computes a netback for each, using the ship's actual
position and capability, the available windows, canal constraints and the terms of each sale.
The highest netback is the best destination for that cargo at that moment, not a permanent
ranking of ports.

## The limits of a price

A price is a marginal value for a defined transaction, not a property of the molecules alone.
An internal transfer price between units of the same company is an accounting allocation. A
model's valuation is the result of its assumptions. A bid is an offer that can be accepted only
on its stated terms and only while it remains open. These may all be expressed in dollars per
GJ, but they answer different questions and cannot be substituted for one another.

The app keeps them separate for this reason. The feed supplies firm bids and reference
observations. The desk records the contracts it has accepted and the prices attached to them.
The advisory valuation estimates what a cargo is worth under assumptions that the operator can
inspect and change. None of those automatically creates a transaction. A bid must be confirmed,
a contract must be signed under its process and a physical delivery must occur before an
obligation is fulfilled. The [commercial authority](../technical/commercial.md) describes how
the app prevents one kind of record from being used as another.

This also explains why there is no single "correct" LNG price to put in a model. A valuation
has to choose a date, a location, a quality, a delivery term and a set of counterparty terms.
When you see a number in the app, the useful question is not only "is this high or low?" but
"what exactly is it a price for, and what can be done with that thing?"
