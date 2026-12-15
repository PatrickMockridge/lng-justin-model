# Interface and map

The interface is a plain browser application: HTML, CSS and ES modules, with no framework
runtime. That does not mean it has no architecture. State has an owner, views are derived
rather than stored twice, and updates are applied in a way that does not destroy what the
operator is doing. The map adds a second rendering system with its own failure modes, so it has
a fallback that keeps the desk usable.

## State and views

`app/app.js` holds the page's view state: which ship and cargo are selected, which tab is
open, filters, the contents of a review sheet in progress, valuation input fields, the active
run and a comparison. The commercial and physical facts live in the latest accepted snapshot.
The rule is that a snapshot supplies facts and view state supplies presentation. Selecting a
ship does not change the fleet; changing a tab does not change the market.

Pure view modules in `app/model/` turn `(snapshot, view state, connection state)` into data
for the components. For example, the cargo board view filters and sorts available cargoes,
the portfolio view derives coverage and blockers from contracts and nominations, and the
commercial view masks amounts and marks actions as unavailable when the connection is stale.
The components in `app/components/` render those values. They do not reimplement the rules.

This separation has a practical payoff. A stale connection can be tested by calling a view
function and checking that prices are null and actions are blocked, without a browser. A
contract policy can be tested through the authority and the same answer can be used to label a
control. The browser suite then checks that the rendered interface tells the same story.

## Updating without resetting the operator

A new snapshot arrives every time the simulation changes. Replacing the entire panel's HTML
on every update would close an open form, lose focus in a search box, interrupt text selection
and reset the scroll position. The app uses targeted rendering and a small DOM morphing helper
(`app/components/morph.js`) to update the existing DOM in place where the structure is stable.
Inputs that belong to the operator, such as a search query or a valuation assumption, are
preserved across updates even when a new snapshot arrives. The UI state rules are specified in
the [UI specification](../reference/ui-specification.md) and verified in the browser tests.

The map is deliberately not recreated on every update. Its sources and layers are created when
the style loads; a snapshot updates marker positions and route GeoJSON rather than replacing
the map object. This is what allows a selected route to stay in view while ships move and
allows the operator to pan or zoom without the view snapping back on each snapshot.

## Starting the map reliably

Mapping libraries have more failure modes than a list. A browser may lack WebGL, a driver may
lose the context, a worker may be blocked by a content security policy, or a large geometry
file may arrive late or fail once. A map that depends on all of those succeeding at once will
fail for a subset of users in ways that look intermittent.

The startup sequence in `app/map/fleet-map.js` handles those conditions separately.

1. **A same-origin worker.** The app uses MapLibre's CSP build and points it at a worker served
   from the application's own directory. The content security policy allows workers from the
   same origin and does not need a blob worker exception. A worker controlled by the page can
   be cached and audited like any other asset.
2. **A style that is complete before it loads.** The initial style defines every source and
   layer the app will use, with empty data. The map waits for the style to load, an error, a
   lost WebGL context or a timeout. It does not wait for a first rendered frame, which can be
   deferred indefinitely in a background tab. Vessels can therefore appear as soon as the
   first snapshot is ready rather than waiting for land geometry.
3. **Geometry loaded separately and retried.** Land and canal data are fetched after the map is
   ready, with a small number of attempts and a short backoff. The fetch response must be
   successful and the data must have the expected shape. Until it arrives, the vessels,
   markers and route overlays work against the blank base; when it arrives, the geography fills
   in. A permanent geometry failure is reported as unavailable data, not as a dead map.
4. **A fallback for no WebGL or a fatal map error.** Before constructing the MapLibre map, the
   app checks that a WebGL context can be created. If it cannot, or if the library is missing,
   the style fails to load or a live map loses its context, the app builds a canvas renderer in
   the same container and replays the latest snapshot into it. The rest of the desk is
   unaffected.

The fallback in `app/map/fallback-map.js` is not a picture. It projects longitude and latitude
to the same Mercator world used by the main map, unwraps land polygons across the date line,
draws land, canals, tracks, planned routes, alternatives and ports, positions the same marker
DOM at the projected coordinates, supports drag panning and wheel or button zooming and fits a
selected vessel. A canvas context is not subject to WebGL availability, so it can serve a
browser or device that cannot use the primary map. It is a reduced renderer: it has no tiles,
rotation or 3D view, and it is slower with very large geometries. That is an acceptable trade
for keeping selection, routes and the commercial desk working.

Both renderers use the same marker helpers in `app/map/markers.js` and receive the same
selection callbacks. The engine is recorded on the map container as `data-map-engine` and the
geometry state as `data-map-data`, which lets the tests and the interface distinguish a
successful map from a fallback and a loaded base from a pending one without guessing from a
pixel. Those attributes are diagnostic, not commercial state.

## Navigation and failure

The URL carries only the identity of a selected ship, not a contract, a tab or a form value.
Reloading with a ship in the URL selects that ship if it exists; a missing ship is an explicit
state rather than a blank page. A review sheet is a view of an instruction that has not yet
been submitted. Closing it discards nothing in the simulation; submitting it sends a command
and the outcome appears in the records.

Errors are shown where they happened and in terms the operator can act on. A stale connection
blocks actions and explains why. A missing geometry file does not remove the vessel controls.
A valuation worker failure leaves the advisory section unavailable while the commercial desk
continues. This is the interface half of the boundary described in the [architecture
chapter](architecture.md): a display failure must not look like a commercial fact.

## Accessibility and shared conventions

Ship markers are buttons with an accessible label containing the vessel's name, navigation
state, cargo state and selection. Ports and canal labels are text, not colour-only signals.
Contract kinds are named in their headings and body copy, not distinguished by colour alone.
The tabs use tab and tabpanel semantics, and controls that are blocked explain the reason
rather than merely disappearing. The [fleet UI contract](../reference/fleet-ui-contract.md)
records the stable requirements and their tests; the [UI specification](../reference/ui-specification.md)
records the broader interaction rules.
