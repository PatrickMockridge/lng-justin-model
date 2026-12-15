# Scenarios and branches

A position can look sound under the conditions expected when it is signed and fail under a
different winter, a terminal interruption or a price move. The scenario track lets you run the
simulation through a stated future and see what the contracts, choices and decisions produce.
It is a deterministic exercise, not a forecast. The scenario's events and prices are part of
the simulation's data; the desk cannot influence them, and the fact that one future is
displayed does not make it more likely.

## The track and its checkpoints

The **Position** tab shows the active scenario track, its description, its horizon and the next
checkpoint. A scenario is a sequence of simulated times. At scheduled checkpoints, events can
change conditions such as regional gas prices, demand strength, offer availability or terminal
acceptance. They take effect at their simulation time, not when the page is opened. If the
clock has not reached an event, it has not happened.

Between checkpoints you can trade, nominate, release, divert and review your book in the
ordinary way. **Advance to next checkpoint** moves the simulation forward to the next scheduled
decision point, applying the events that fall due on the way. It is available only while the
feed is live and a checkpoint remains before the horizon. You can also let the clock run, but
the explicit advance is useful when you want to think at a decision point without time
slipping past.

When a checkpoint arrives, the panel shows the events that have occurred. They are facts about
the track, not recommendations. An increase in a regional price may make a destination sale
look better; it may also make the price of covering a supply obligation higher. Read the
effects on both sides of the book before acting.

## Branching

At a checkpoint, **Branch from this checkpoint** creates a new run. Choose a future from the
list first. The choice can be the same scenario track or a different one, provided the track
is defined for the simulation and agrees with the parent up to the fork.

A branch is not a second live market alongside the first. The worker takes the commands the
parent had executed up to the fork, replays them from the beginning with the chosen future and
checks that the parent and branch snapshots agree at the fork. The commercial book at that
point is the same. Only after the fork does the chosen future apply. If the scenarios differ
before the fork, the worker refuses the branch and says so; choosing the same future or a
checkpoint where the conditions still agree avoids the problem.

The new run becomes active, paused at the fork unless you resume it. You can switch between
runs with the run buttons. Each run keeps its own command history and state. A decision made
in one branch does not change another. This lets you test a different choice in the same
future, or carry the same book into a different future, without contaminating either.

Branches live in memory for the session. Reloading the page discards them. They are evidence
about the model's logic and your decisions, not saved scenarios that can be exported.

## Comparing runs

When more than one run exists, **Compare runs…** produces an after-action comparison. It
evaluates each run to its scenario horizon from the contracts, nominations, delivery evidence
and recorded blocks in that run. It is not an optimal policy and does not add trades you did
not make. If a run has not reached its horizon when compared, the evaluation takes the book as
it stands and applies no new decisions to the remaining time. That is useful for seeing what
the existing obligations imply under the future, but it is not a simulation of what a cleverer
operator would do later.

The comparison keeps two questions separate:

- **the same future, a different decision**: did a nomination, release, acceptance or diversion
  change cover, flexibility, blocks or contribution under the same scenario?
- **the same book, a different future**: how did the obligations and the recorded decisions
  perform when prices, demand or terminal acceptance changed?

The measures include demand and supply cover, route-locked voyages, choices still open,
obligations needing attention and a **simulated contract contribution** in dollars. The
contribution is built from fulfilled term sales and supply at the contract prices, confirmed
spot sales, voyage fixture charges and diversion charges. It is bounded: it is not a cash
balance, profit and loss statement, margin calculation, tax computation or discounted
valuation. An unfulfilled obligation is reported as a breach, not converted into a monetary
penalty. Energy and money are shown as separate quantities so that a higher contribution does
not hide a cargo that was not delivered.

No branch is ranked as the winner. A branch that contributes more may have taken more risk,
used more flexibility or depended on an event that could have gone the other way. The
comparison is a record of differences, and its purpose is to make the trade-offs visible. The
[technical chapter on scenarios](../technical/scenarios.md) describes how the replay and the
measures are constructed.

## A way to use it

A practical sequence is to pause at a checkpoint, note the current position, and branch before
making the decision you want to test. In one branch, accept the offer or make the nomination.
In the other, release or decline. Advance or let each run reach the same point again, then
compare. Do not change the scenario and the decision at the same time if you want to attribute
the difference to one of them: use two comparisons if you need both.

The comparison cannot tell you which branch was the better decision in advance. It tells you
what the recorded difference was under the stated future. That is the most a deterministic
scenario can answer, and it is why the app keeps the result separate from both the advisory
valuation and any claim about the real market.
