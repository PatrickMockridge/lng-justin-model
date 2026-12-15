# Reference voyage inputs

The demonstration is a constructed case, not a vessel fixture, a cargo certificate or a
market observation. The inputs are chosen together to be internally plausible and to put
the daily boil-off rate in a familiar order of magnitude. They are not fitted to a
particular ship, terminal or trade.

## Cargo

| Input | Demo value | Basis |
| --- | --- | --- |
| Composition | methane 0.92, ethane 0.05, propane 0.02, nitrogen 0.01 | A lean LNG composition. |
| Moles | 4.0e9 mol | About 70 kt with this composition, a conventional LNG carrier parcel. |
| Pressure | 120 kPa | A representative cargo-tank pressure. |

## Ship and conditions

| Input | Demo value | Basis |
| --- | --- | --- |
| Effective tank UA | 3000 W/K | Chosen with sea temperature and cargo temperature to give about 0.1% of the cargo per day as boil-off. This is an effective parameter, not a measured vessel UA. |
| Propulsion power | 15 MW | A representative demand for a conventional LNG carrier under way. |
| Reliquefaction capacity | 100 mol/s | About 140 t/day, sized above the demo boil-off so the plant can act on it. |
| Reliquefaction work | 23 kJ/mol | About 0.36 kWh/kg of vapour. |
| Reliquefaction efficiency | 0.4 | Fraction of fuel gas value delivered as shaft work. |
| Sea temperature | 288 K | A warm-route condition. |
| Leg duration | 3 days | One market interval and one leg. |

The actual model result with these inputs is about 4,250 kmol/day of vapour generated for
a 4,000,000 kmol cargo, or about 0.11% per day. Core legs are labels and durations, not
geography. Weather, currents, canal routing and port time are not modelled by the core.

## Fleet interface geography

The fleet map's land comes from Natural Earth 1:50m land (public domain). Routes are generated
offline on a navigable-water grid and checked in Web Mercator against those same polygons;
committed sea legs are in `app/data/routes.json`. Straits are represented by curated sea waypoints.
Suez and Panama are registered canal edges through curated channels with dated rule snapshots in
`app/data/canals.json`; see `docs/canals.md` for sources and limits. Pilotage, booking, queues,
traffic separation, weather and currents are not modelled. Routes are for display and are not
navigation data.

The fleet's ships, positions, cargo records, optionality and quotes are synthetic. No vessel,
cargo or price in the fleet interface is an observation.

## Market

| Input | Demo value | Basis |
| --- | --- | --- |
| Forward price | $9/GJ at both hubs | A round, illustrative level. |
| Destination spread | ±$3/GJ | An explicit sensitivity control. |
| Pricing weight of A tight | 50% | An input to the valuation, not a forecast. |
| Bought fuel price | $10/GJ | An illustrative fuel level. |
| Discount factor | 0.9997 per 3-day leg | About 3.7% a year if compounded over the modelled leg length. |

The two-outcome tree does not impose a no-arbitrage relationship between the forward
price and the two branch prices. It is an explicit scenario market. The seed selects
which branch is revealed at the diversion point; replaying the same seed and commands
gives the same voyage.

## Advisory valuation assumptions

The cargo desk's advisory valuation uses the same illustrative levels as a single-node
forward market: forward price $9/GJ, bought fuel price $10/GJ, discount factor 0.9997 and sea
temperature 288 K, under assumption set `demo-advisory-assumptions-2026-12` v1. Cargo and
ship physical parameters come from the demo provenance above and from the feed snapshot;
missing assumptions or physical inputs produce no model value. These are conditional
estimates, not market observations or recommendations.

## Commercial demo terms

The firm bids, diversion charges, terminal acceptance outcomes, workflow delays and risk
limits are synthetic scenario inputs described in
[`commercial-model.md`](commercial-model.md). The sale template is one explicitly labelled
demo template, not a market standard. Buyers are deterministic from the scenario seed and
cargo facts and never read the desk valuation model or indicative reference quote.

Contract offers, origin and destination clauses, voyage fixtures, scenario tracks and their price
or terminal events are likewise synthetic scenario inputs. The trading-house scenario result is a
bounded ledger of feed-priced contracts and physical deliveries; it is not cash accounting, a
forecast or the Rust advisory valuation model. Fewer than the required assumptions still produce
no model value, separately from those authoritative results.

## What is not sourced

The prices, routes, ships and cargoes are simulated. No result in the demonstration is a
trading recommendation or a project valuation. The component properties and equilibrium
calculations come from the pinned Azoth revision.
