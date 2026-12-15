# Canal model

The fleet page models Suez and Panama as navigation edges with ship limits. The simulator decides
whether a ship may transit and selects a route; the page only renders the supplied decision.

## Rules are dated data

`app/data/canals.json` carries immutable rule snapshots with an authority, documents, effective date
and as-of date. A snapshot contains lanes. A lane accepts named vessel types and sets maximum length
overall, beam, air draught and condition-specific draught. The evaluator is generic; Suez and Panama
are data, not special cases in the route code. A missing reference, unsupported limit or date with
no applicable snapshot denies transit.

- **Suez.** Suez Canal Authority Rules of Navigation, Article 52 and Tables 1-2, plus the February
  2026 SCA statement on normal beam and special transits. The snapshot uses 400 m length overall,
  75 m normal beam, 68 m air draught and the published beam-dependent laden draught table; ballast
  has the 12.19 m recommendation. The older 77.5 m rule ceiling is recorded in the notes. Special
  approval above the normal beam is not assumed.
- **Panama.** Panama Canal Authority vessel requirements and the recorded operational draft
  advisory. The snapshot models Neopanamax (366 m, 51.25 m beam, 15.24 m tropical-fresh-water
  draught, 57.91 m air draught) and Panamax (294.13 m, 32.31 m, 12.04 m, 57.91 m) as separate
  lanes. The Neopanamax draft is the value effective for this snapshot, not a permanent limit.
  Q-Flex-like 50 m beam fits Neopanamax; Q-Max-like 55 m does not.

Draughts carry a water reference. The ship supplies declared seawater and tropical-fresh-water
draughts for laden and ballast conditions; the evaluator never compares unlike references. The
demo dimensions are representative ship classes, not measurements of named ships.

## Routing and geometry

`tools/routes/network.json` and `app/data/routes.json` provide sea edges between ports, junctions,
approaches and canal gates. Canal edges are built from the committed centerlines. Sea edges avoid
land and the registered canal barriers. A canal edge may cross land only inside its registered
corridor; `tools/routes/route_geometry.mjs` rejects any other crossing.

For each leg the route service evaluates every canal, considers the best all-sea path and paths
through each permitted canal, excludes ineligible candidates and chooses the fastest remaining
route. A cheaper rejected candidate is retained with its failed check for display. Outbound laden
and inbound ballast legs are routed separately because condition can change draught and therefore
eligibility.

Each path has sea stages timed by distance over speed and canal stages timed by the selected lane's
indicative transit. Queues, booking slots, convoy timing, tolls and water-level waits are not
modelled, so ETAs are optimistic in that respect.

## Scope and sources

The model is for the simulator and for explaining ships' visible constraints. It is not operational
advice. Rules change through canal-authority notices and advisories; update a dated snapshot rather
than editing route or page logic. Booking, special permits, pilotage, under-keel clearance, weather,
tides and chart-quality canal geometry remain outside the model.
