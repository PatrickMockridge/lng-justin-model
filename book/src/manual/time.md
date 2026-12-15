# Time and work

The simulation has its own clock. The top bar shows the current simulation time, the feed
sequence and the simulation's connection state. **Pause** stops the clock; **Resume** starts it
again. The speed selector changes how quickly simulation time passes relative to real time.
Pausing freezes the vessels, the market, bid windows, diversion deadlines and commercial
processing together. It is the normal way to read a review sheet or think through a decision
without a deadline passing underneath you.

A paused simulation is still live. Pausing is a state of the simulation, not a failure of the
connection. You can submit valid instructions while paused, and they are processed against the
current simulation time. The clock only moves when resumed.

## The feed and its freshness

The page does not calculate commercial outcomes itself. It receives complete snapshots from
the simulation and sends instructions to it. A snapshot replaces the page's view of the
simulated world rather than being merged into it piece by piece. This keeps the displayed
vessels, cargoes, bids, contracts and obligations consistent with one another.

The feed pill shows whether the page is currently receiving live updates. If it stops, the
last accepted snapshot remains visible, but the app marks it as stale and changes what it will
let you do:

- prices, values and other amounts that could be relied on for a commercial decision are
  withheld rather than shown as if current;
- buttons that would submit a sale, diversion, nomination or acceptance are blocked;
- the record does not change to reflect the stale display. When a live snapshot returns, the
  page is rebuilt from it.

The app also distinguishes freshness from simulation time. A paused clock does not make the
feed stale, and a live connection does not mean that simulation time is passing. The clock
answers "when is it in the model?" The connection answers "can I rely on this view of the
model now?" Keeping the two apart avoids treating an old price as a fact merely because time
has stopped.

## The work queue

The **work queue** in the side panel lists items that need attention and puts the earliest
simulation deadline first. Depending on the state of the simulation, it can contain:

- firm bids that will expire;
- diversion rights whose deadline is approaching;
- instructions that have been submitted but are not yet resolved;
- agreements or contracts waiting for the simulation to record confirmation or another
  documentary step.

Selecting a queue item opens the relevant cargo in context. It does not discard the vessel
selected on the map, so you can see the physical route while reading the commercial item.
When nothing is waiting, the queue says so. An empty queue is not a statement that there are
no risks or opportunities, only that no item currently meets one of the queue's triggers.

The queue is ordered by simulation time. If you leave the clock running while a bid approaches
its deadline, the simulation can move past the deadline and the bid will expire. Pause, or
work at a slower speed, when you want to compare alternatives before deciding. An instruction
submitted before a deadline is retained with its simulation timestamp; it does not need to be
the last thing to happen in a tick.

## Instructions and outcomes

When you confirm an action, the page submits an instruction with a stable identifier. The
result is an instruction status, not an immediate success banner. The same identifier cannot
be used to perform the action twice: a repeated submission returns the original result without
creating a second agreement, nomination or sale.

A submitted instruction can be accepted, rejected or still unresolved. Acceptance means the
simulation has taken the action into its state. A rejection has a reason and a block code, and
the record remains visible in the history. Being accepted is not the same as physical
delivery: an accepted sale can still wait for cargo and voyage events, and a nomination is
fulfilled only when the delivery evidence reaches the simulation. The **Trade book** and its
history show the difference.

This chapter has described the mechanics common to every action. The next chapters follow the
three places where you use them: the market, the position and the scenario controls.
