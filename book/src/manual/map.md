# Map and fleet

The map is the physical view of the simulation. It shows the world, the fleet's current
positions, the sea routes the simulation supplies, the ports that matter to a selected cargo
and the canal labels. It does not calculate a route. A line on the map is a route the vessel
has been given or a permitted alternative, not an invitation to draw a shorter one.

Vessels move as simulation time advances. A marker is tied to a geographic position, so it
stays over the same point on the coast or in the ocean as you zoom, pan or resize the window.
A vessel's arrow shows its heading, and its appearance and accessible label indicate whether
it is under way or in port and whether it is carrying cargo. Selecting a marker selects the
same vessel in the list and in the cargo workspace.

## Finding and selecting a vessel

You can select a vessel in three places:

- by clicking its marker on the map;
- by choosing it from the **Fleet** tab, which lists the simulated ships and their states;
- by opening a cargo in the **Cargo market**, which selects the vessel carrying it.

A selection is not a filter on the clock or the market. The simulation continues while a
vessel is selected, unless you pause it. Returning to the **Fleet** tab gives the whole-fleet
view and clears the single-vessel route emphasis.

When a vessel is selected, the map shows its recent track, its planned route, its current
position and the relevant ports: its next destination, the loading port of its cargo and any
alternative destinations currently open to that cargo. If the cargo can still be diverted, the
alternatives appear as dashed lines in a distinct colour. They show what the cargo is allowed
to reach. They do not change its destination. Only an accepted diversion changes the planned
route.

The map fits the selected vessel's route and alternatives the first time you select it. The
view is not repeatedly reset while the vessel moves, so it does not jump away from where you
were looking. Selecting the fleet view or another vessel fits again.

## Ports, canals and routes

Ports are marked with a dot and a name when they belong to the selected vessel or cargo.
Canal names appear where the model represents a canal. The geometry of land, canals and routes
comes from data files served with the app, not from a live mapping service. A route may pass
through a canal only if the ship and the dated canal rules allow it. The app shows the result
the simulation has produced; it does not offer a manual override that would let a ship ignore
a canal limit.

A route that crosses the edge of the world map is drawn across its true span rather than as a
line running backwards across the screen. This matters when a ship is in the Pacific and its
next port is on the other side of the date line. It is a display problem with a real
consequence: a misleading wrap could make a destination look closer or further than it is.

## When the map is not using WebGL

The normal map is rendered by MapLibre in the browser using WebGL. If the browser or device
does not provide WebGL, if the renderer fails to start, or if the drawing context is lost while
the app is running, the app switches to a simpler two-dimensional canvas rendering. You do not
need to choose this mode. The map area remains in the same place and the rest of the desk is
unchanged.

The fallback shows the same fleet positions, tracks, routes, alternatives, ports and canals,
with the same selection and marker behaviour. It supports dragging to pan, the wheel or the
zoom buttons to zoom, and it refits the view when you select a vessel or return to the fleet.
It is less capable than the WebGL map, particularly on very large screens or with many route
overlays, but it is a working map rather than an error message.

If geometry is still loading when the map appears, vessels and markers are shown first. The
land and canals fill in when their data arrives. A failed geometry request is retried before
the app gives up. If it ultimately cannot be loaded, the vessel and simulation controls still
work; the map simply cannot draw the missing geography. The [technical chapter on the
interface](../technical/interface.md) explains the startup sequence and why it was built this
way.

## A note on navigation

The routes are for the exercise. They are not charts, do not include every navigational
hazard or restriction and must not be used for real voyage planning. Canal dimensions and
rules in the repository are dated inputs for the simulation; they are not a substitute for
current official information.
