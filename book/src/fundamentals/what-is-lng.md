# What LNG is

Natural gas drawn from a reservoir is mostly methane, but it is not pure methane. It carries
ethane, propane, butane and heavier hydrocarbons, nitrogen, carbon dioxide and traces of other
components. The proportions vary by field and change as a field is produced. What a buyer
receives is therefore a mixture with properties, not a chemical compound with one fixed set of
numbers.

Liquefied natural gas, or LNG, is that mixture cooled until it condenses. At atmospheric
pressure methane boils at about −162 °C. A mixture containing heavier components liquefies at a
somewhat higher temperature, so a real cargo is held in a narrow cryogenic range rather than at
one universal temperature. It is stored and carried at close to atmospheric pressure, in
insulated tanks, as a boiling liquid.

Cooling does one large thing and several inconvenient ones. The large thing is density: liquid
natural gas occupies roughly one six-hundredth of the volume of the same gas at ordinary
conditions. Gas that would need an uneconomic pipeline, or could not be moved at all, can be
put in a ship. The inconveniences are the reason LNG is an industry rather than a simple
refrigeration step. The cargo has to be kept cold for weeks. Heat leaks in through insulation
and pipework, so some liquid continuously evaporates. The equipment that removes that vapour
and manages the tank atmosphere is part of the ship. And because the cargo is a mixture,
boiling changes its composition.

## The chain

LNG is the middle of a chain of conversions:

1. Gas is produced and treated to remove components that would freeze, corrode equipment or
   fail the sales specification.
2. It is liquefied in a plant, stored in cryogenic tanks and loaded into a ship.
3. The ship carries it as a boiling liquid and manages the vapour produced by heat ingress.
4. At the receiving terminal it is unloaded, stored, warmed back into gas and sent into a
   pipeline or used directly.

Every step consumes energy, loses a small amount of material or changes who bears the cost of
doing so. The commercial terms of a sale decide where those costs sit. That is why a price at
the point of loading and a price at the point of delivery are not the same number.

## Boil-off

Boil-off gas is the vapour that forms when heat enters the cargo. It is not simply gas escaping
through a hole. A ship can burn some of it as fuel, send it to a reliquefaction plant and
return it to the tanks as liquid, or keep it in the system until it can be used. Venting to
atmosphere is an abnormal operation, not the normal way to dispose of boil-off.

How boil-off is handled changes the delivered cargo and the fuel bill together. Burning cargo
vapour avoids buying fuel, but the energy burned is not delivered. Reliquefying it preserves
more of the cargo and uses work; that work usually comes from fuel, which may itself be cargo
vapour. There is no free choice between "saving the gas" and "paying for fuel". A proper
account of a voyage has to follow both the material and the energy.

The mixture also matters here. Methane, the most volatile main component, tends to leave the
liquid first. Over a voyage the remaining liquid can become richer in heavier components, while
nitrogen and methane concentrate in the vapour. Tanks can become stratified, and mixing layers
of different density can produce rapid evaporation. Those are operational concerns with their
own procedures. This book uses them only to make one point: LNG in a tank is a changing
mixture, not a frozen quantity of a homogeneous product.

## Measuring a cargo

Because composition varies, a quantity of LNG is not fully described by its volume or its
mass. Contracts usually transfer a quantity of *energy*, with quality limits alongside it.
Energy is quoted in gigajoules (GJ) or million British thermal units (MMBtu). One MMBtu is
about 1.055 GJ. A tonne of LNG contains roughly 50 GJ of energy, but the exact figure depends on
its composition, so a tonne-to-energy conversion is an estimate unless the cargo has been
analysed.

Gas volume is similarly awkward. A cubic metre of gas has a small energy content that depends
on temperature, pressure and composition. LNG is often discussed in tonnes or cubic metres of
liquid because those are useful for ships and tanks. It is priced in money per unit of energy
because that is what the buyer can use and what the seller has actually transferred.

Two gas-quality measures recur:

- **Calorific value** is the energy released by burning a quantity of gas. Gross and net
  calorific values differ by whether the latent heat of the water produced in combustion is
  counted.
- **Wobbe index** combines calorific value with relative density. It is a convenient measure of
  whether a gas can be burned in a particular appliance or network at a similar pressure
  without changing the burner.

Nitrogen lowers calorific value. Heavier hydrocarbons raise it. A cargo outside a terminal's
limits may need blending or may not be acceptable at all. Quality is therefore part of the
product specification and a source of price difference, even when two cargoes have the same
energy.

## What makes it dangerous

LNG is cold enough to damage tissue and make ordinary structural materials brittle. Its vapour
is flammable over a range of concentrations in air, can travel as a cold dense cloud and can
displace oxygen in confined spaces. It is colourless and has no added odourant. The white cloud
sometimes visible at a release is usually condensed water in the air, not a marker of the gas's
extent.

These facts shape terminal siting, ship design, exclusion zones and operating procedures. They
do not play a part in the pricing model in this repository, but they explain why LNG cannot be
handled like an ordinary refined product at a convenient quay. The infrastructure is specific
to the commodity and expensive to duplicate.

## Where this book goes next

The properties above are enough to see why production, shipping and trading have their own
shape. The next chapter follows the gas into a liquefaction plant. The rest of this part builds
towards the ideas the app models: a cargo with an energy content and a physical position, a
contract that fixes some choices and leaves others open, and a decision that can wait for
information.

The app's physical model begins from this picture and deliberately narrows it. It follows four
components in one saturated liquid cargo, the heat entering it and the ways vapour is disposed
of. It does not model stratification, rollover or a multi-tank ship. Those limits are described
in [the physical model](../technical/physical.md).
