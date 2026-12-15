# Producing LNG

An LNG plant does not manufacture gas. It takes gas that already exists and turns it into a
form that can be moved. That sounds like a minor distinction, but it explains much of the
industry's financial character. The resource is upstream. The plant is a large, capital-heavy
conversion asset sitting between a gas field and a market that may be on the other side of an
ocean. Once built, its main variable cost is the gas and the energy used to liquefy it; most of
what it cost to build cannot be recovered by using it less.

## Treating the gas first

A liquefaction train is a cold place. Anything in the feed that becomes solid at cryogenic
temperature will block equipment; anything corrosive will attack it; anything that will not
condense will accumulate in the product. Feed gas is therefore treated before it is cooled.

Typical stages remove acid gases such as carbon dioxide and hydrogen sulphide, water, mercury
and heavier hydrocarbons. Molecular sieves remove residual water and carbon dioxide to very low
levels. Heavy components may be fractionated out as natural gas liquids and sold separately.
The exact configuration depends on the field. A plant designed for one gas composition may need
changes to accept another.

The result is a treated gas close enough to a defined specification to be liquefied, stored and
sold. The specification follows the cargo through the chain. A terminal that can receive one
plant's output may reject another's, not because it is not natural gas but because its
composition falls outside the acceptance range.

## Liquefaction

Liquefaction removes heat from the gas until it condenses. In principle this is refrigeration.
In practice it is done on a very large scale with carefully integrated heat exchange, because
the temperature falls across a wide range and the efficiency of the cold end matters to the
plant's energy use.

The main families of process differ in how they supply cold:

- **Cascade** processes use several refrigerants with different boiling points, each suited to
  a temperature range.
- **Mixed-refrigerant** processes circulate a mixture whose composition is chosen so that it
  evaporates and condenses across a range of temperatures, matching the cooling curve of the
  gas more closely.
- **Expander** processes use the gas itself, expanded through a turbine, to provide cold. They
  are common on smaller plants or where the feed has useful pressure to recover.

Large baseload plants generally use mixed-refrigerant designs, often with more than one
refrigerant circuit. Proprietary variants differ in equipment, efficiency and operating
envelope. The details are engineering choices; the commercial consequence is common to all of
them. The plant consumes a significant share of the gas it takes in, or bought power, to drive
compressors and remove heat. That own-use energy is one reason the energy sold is less than the
energy received.

A train is one largely independent liquefaction line. Plants are described by the number and
size of their trains because capacity arrives in large increments. A new train is a project,
not an expansion of a pipe.

## Storage, loading and continuous operation

Liquefied gas goes into insulated storage tanks before it is loaded. The tanks boil off a
small amount as heat leaks in, and the vapour is handled within the plant. A jetty connects
storage to ships through insulated loading lines that must be cooled before they can carry
LNG. Loading a ship is therefore not like filling a tank with diesel from a truck. It is a
planned cryogenic operation with rates, temperatures and vapour return arranged between the ship
and the terminal.

The plant prefers to run steadily. Compressors and heat exchangers are efficient at a design
point, start-up and shutdown take time and consume gas, and repeated thermal cycling stresses
equipment. Output can be turned down within limits, but it cannot follow a price spike the way
a gas well with spare capacity can. Maintenance is scheduled, and an unplanned trip can remove
a whole train from the market for days or longer.

This is a physical source of slow adjustment. Demand can change quickly with weather or with a
price signal; liquefaction capacity responds slowly, and new capacity responds over years. The
result is a market that can move from tight to oversupplied in large swings.

## Who pays for the plant

Liquefaction is expensive to build, takes years, and needs a very large and secure flow of gas
to justify its scale. A developer usually needs to demonstrate both supply and a route to
market before finance is available. Long-term sales agreements are one way to do that. They
give the plant a revenue stream with known quantities and a price formula, against which lenders
can lend and equity can accept construction and completion risk.

Two broad commercial models follow.

**Tolling.** The plant owner provides liquefaction as a service and receives a fee for
processing a customer's gas. The customer supplies the gas and generally owns the LNG and the
market exposure. The plant's return is closer to a capacity charge, though availability and
performance still matter.

**Merchant.** The plant buys or owns gas, produces LNG and sells it, often under a portfolio of
long-term and shorter agreements. It carries the spread between its feed and liquefaction cost
on one side and the realised sales price on the other. Some plants mix the models across
trains or over time.

Real projects also involve equity partners, host governments, pipeline suppliers, shipping and
sometimes a single buyer who is effectively part of the financing structure. The commercial
arrangements allocate construction risk, supply risk, operating risk and market risk. The
contracts are not an afterthought to the engineering; they are what make the engineering
financiable.

## Take-or-pay and destination clauses

Two contractual ideas are closely associated with LNG's capital intensity.

A **take-or-pay** obligation requires a buyer to pay for a contracted quantity whether or not
it takes delivery, subject to agreed exceptions. If demand falls, the buyer may still owe the
capacity charge; it can take the gas later only within the contract's rules. From the seller's
side this supports the revenue needed to pay for capacity. From the buyer's side it turns a
flexible purchase into a fixed commitment with limited options to reduce it.

A **destination restriction** limits where the buyer may deliver or sell the cargo. Historically
it protected a seller's other markets from being undercut by its own buyer. A modern agreement
may instead grant a defined destination range, allow diversion to a list of ports, share the
benefit of a better destination, or permit resale subject to conditions. The economic question
is always the same: who has the right to choose the destination, when must that choice be
made, and who bears the cost and receives the benefit of changing it.

Both clauses are attempts to deal with a physical fact. A train built for one market cannot
simply be moved, and a cargo sold into another market changes the competitive position of
everyone already there. Contracts allocate the resulting risk and opportunity.

## Why this matters for trading

The plant supplies cargoes, but it does not supply them on demand at a spot price. Its output
is largely committed in advance, its flexibility is bounded by operating limits and its
contracts may specify who chooses the destination. A trade therefore usually involves
rearranging claims over cargoes that the plant was already going to produce, rather than
calling forth new production.

This is also why a cargo can be subject to several contracts at once. It may be bought under a
long-term supply agreement, carried under a voyage charter and sold under a different
long-term or spot agreement. Each deal fixes a different thing: volume over a period, a
particular ship and route, or a particular cargo and destination. The app's commercial book is
built around that separation. [Position](../manual/position.md) shows how the three kinds of
commitment fit together.

The model in this repository does not include a liquefaction plant, its efficiency or its
emissions. Cargoes appear from the simulated feed with a load port and an energy quantity. The
production chapter is here because it explains the contracts and constraints that the rest of
the app takes as given.
