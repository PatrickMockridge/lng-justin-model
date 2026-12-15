# The ships

An LNG carrier is a ship built around a cold, boiling cargo. Its tanks are insulated pressure
vessels held close to atmospheric pressure; its machinery must manage vapour as well as propel
the ship; and its cargo operations must be compatible with the terminals at both ends. The
combination makes the fleet expensive, specialised and unusually important to the value of a
cargo.

A ship does more than add a freight rate to a purchase price. It turns a cargo at one place and
time into a possible cargo at another place and later time, while consuming some of the cargo
or bought fuel to make the journey. Where the ship is, what it is capable of doing next, and
who has the right to direct it determine which trades are actually available.

## Keeping the cargo cold

A tanker's hull does not simply hold a refrigerated tank in the way a refrigerated container
holds food. The cargo is kept cold by insulation and by managing the vapour that heat ingress
produces. Two containment families have dominated the fleet.

**Membrane ships** have a thin, flexible metal barrier supported by the hull structure through
an insulation system. The cargo is contained by the membrane and a secondary barrier, with the
insulation keeping heat out. Several membrane designs differ in their barrier materials and
arrangement. The cargo is loaded into the volume bounded by the hull, so a membrane ship can
usually carry more cargo for a given hull size.

**Moss-type ships** carry independent spherical tanks that sit within the hull and support
themselves. The tanks are thick aluminium and heavily insulated. The spherical shape is
efficient for pressure and was historically simpler to build and operate. It leaves more
unused space around the tanks, so such a ship often carries less cargo for the same overall
dimensions. Both families have long service records; neither is simply obsolete.

The choice affects cargo capacity, boil-off performance, terminal compatibility and the cost of
newbuildings. For trading, the important point is that ships are not interchangeable boxes.
Their tanks, pumps, manifolds, vapour-handling systems and dimensions must match what a
terminal can accept.

## Boil-off and the fuel account

Heat entering the tanks evaporates liquid. The vapour can be:

- burned in the main engines as fuel;
- burned in auxiliary engines or boilers;
- sent to a reliquefaction plant and returned to the tanks as liquid;
- held and used later in the voyage, subject to tank pressure and capacity;
- vented, which is abnormal and regulated rather than a routine disposal route.

A traditional steam-turbine carrier burned boil-off gas in boilers to raise steam for propulsion.
That disposed of the vapour but was thermally inefficient. Dual-fuel diesel-electric and
dual-fuel two-stroke engines can burn natural gas with a small amount of pilot fuel, and some
modern ships add reliquefaction so that vapour not needed for propulsion can be returned to the
cargo. High-pressure and low-pressure gas engines handle the fuel at different pressures and
have different methane-slip characteristics; methanol and other fuels are also entering the
fleet. The engineering details differ, but the commercial question is shared: how much cargo
energy is delivered, and what did it cost in fuel to get it there?

There is no universal "correct" speed or handling policy. Sailing faster usually burns more
propellant over the same distance, but a shorter voyage means less time for heat to enter and
can meet a delivery window or release a ship sooner. Slower steaming can reduce propulsion
fuel but lengthens the exposure to boil-off and may miss a laycan. Reliquefaction preserves
cargo but consumes work. The best combination depends on the destination prices, fuel prices,
charter terms, time and the ship's equipment. The model in this repository makes this trade-off
explicit for a simplified cargo and ship; see [valuation and option
value](../technical/valuation.md).

Boil-off also changes quality. Methane and nitrogen leave the liquid preferentially, so the
remaining cargo becomes richer in heavier components. That can affect calorific value and the
receiving terminal's acceptance. Real ships and terminals manage this with sampling and
measurement. The model tracks four components and composition, but not every operational
detail.

## Preparing a ship to load

A ship that has been waiting or sailing in ballast does not arrive with an empty cargo system
at loading temperature. Tanks can be kept cold with a small heel of LNG, or warmed and cooled
again for maintenance or a change of cargo. Cooling down a warm ship consumes time and energy;
the vapour produced has to be managed and may be returned to the terminal. Loading rates,
pressures and temperatures are agreed between the ship and the terminal.

On discharge, pumps transfer liquid ashore and vapour displaced from shore tanks may be
returned to the ship or handled at the terminal. A small heel is commonly retained to keep the
tanks cold for the next loading, although the amount and practice vary. This is why "full
cargo" is a commercial and operational term rather than a claim that every cubic metre of
tank volume contains saleable product.

For the trading desk, these details create time and cost between a cargo being available and a
ship being ready to lift it. They also mean a ship cannot always redirect instantly. A vessel
committed to a voyage has a route, a cargo state and terminal arrangements that constrain what
can change.

## Ports, canals and compatibility

An LNG carrier needs a terminal that can berth it, connect to its cargo and vapour systems and
handle its size. A large ship may not fit a small terminal; a ship with a particular
containment system or manifold may need special arrangements; draft and beam may limit a port
or canal. These are not details that a trader can ignore. A cargo is deliverable only where the
ship and terminal can physically meet.

Canals add a specific kind of constraint. Transit depth, width, air draft, tug requirements and
the time a ship occupies a convoy limit which ships can pass and when. Some LNG carriers can
transit the Suez Canal and some cannot; Panama has its own size and draft limits. The
restrictions change with canal works, water levels and rules, which is why the repository
treats canal rules as dated inputs rather than a permanent fact. The model's canal data and its
limits are described in [the canal model](../reference/canals.md).

A route is therefore not a straight line between two ports. It is a sequence of legs through
water and infrastructure that the ship can use. The app draws routes supplied by the feed and
never invents a shortcut to make a diversion look possible.

## Who controls the ship

There are several ways to pay for the use of a ship.

Under a **voyage charter**, the owner provides a ship, crew and most services for an agreed
voyage or series of voyages. The charterer pays freight, often on a per-unit-of-cargo basis,
and may pay for time in port beyond laytime as demurrage. The owner generally bears the cost of
operating the ship, while the charterer bears the commercial risk of the voyage.

Under a **time charter**, the charterer pays hire for the use of the ship for a period. The
owner usually provides crew and technical management; the charterer directs employment and
bears many voyage costs such as fuel. This gives the charterer much more control over where
the ship goes and when, at the cost of paying hire whether or not the market moves in its
favour.

A **bareboat charter** transfers more responsibility to the charterer, including technical
operation, in return for lower hire. Ownership and control are separated still further.

The charterparty, not just the bill of lading or sale contract, determines who may order a
diversion and who pays for it. A seller under a delivered sale may control the ship and keep
the destination option. A buyer under an FOB sale may control it and carry the freight and
diversion risk. If the ship is on a time charter to a trading house, the house may be able to
redirect it within the charter's trading limits. Those limits are contractual and physical at
the same time.

The app simplifies these arrangements. It does not model owners, charterparties or hire
payments separately. It does model the consequences that matter to the desk: a vessel has a
position and a planned route; a cargo has a destination and, while open, permitted alternatives;
and a contract or nomination can lock a destination, preventing an otherwise permitted
diversion. The [commercial model](../reference/commercial-model.md) states exactly how those
blocks work.

## Shipping as part of the trade

The practical consequence is that a cargo's value cannot be separated from shipping. Suppose
two destinations offer different prices. The higher price may be too far away, need a canal
the ship cannot transit, require a ship that is not available or consume so much cargo as fuel
that the net receipt is lower. Suppose a ship is already near a port with a cargo that has lost
value; ballast voyage costs and the cost of repositioning may make it rational to accept a
lower price nearby rather than chase a better one.

This is why traders speak of a **netback**: the destination price less the costs of getting
there, expressed back at the point of loading or purchase. It is also why shipping can be a
source of profit separate from price speculation. A trader who can combine a cargo, a charter
and a sale more cheaply than another can earn the difference without predicting the gas price.
The next chapter sets out the contract terms that make such combinations possible, and the
pricing chapter shows the netback arithmetic.
