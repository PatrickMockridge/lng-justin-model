# Feeds, schemas and validation

The page and the simulation exchange data across a worker boundary. That boundary is a small
message protocol rather than a network API, but it has to solve the same problems a feed does:
deliver a consistent view, reject malformed data, make retries safe and preserve the meaning of
history when the data model changes. The app's feed modules and validators are the guard
between an uncontrolled message and the commercial views.

## Snapshots

A snapshot is a complete statement of the simulated state at a simulation time, emitted by an
authority. It includes the clock and connection-neutral simulation state, vessels and their
positions, cargoes, ports, quotes and bids, agreements, contracts, nominations, offers,
scenario state, results and audit history. A snapshot replaces the page's previous view whole.
It is not a patch and the page does not merge fields from two snapshots.

This choice removes a class of subtle errors. If a vessel moves and a contract changes in the
same interval, a view built from the new vessel and the old contract could show a destination
the ship is not visiting. A complete snapshot lets the page derive all views from one coherent
state. The cost is bandwidth and allocation, which is acceptable for a single-browser
simulation with a few dozen ships. The page validates the envelope and treats an invalid
snapshot as no update rather than partially applying it.

The snapshot carries a sequence or simulation time used to order updates. A delayed snapshot
that arrives after a newer one must not roll the view backwards. The connection layer tracks
freshness separately from the simulation's own clock. A paused simulation can still have a live
connection; a running simulation whose messages have stopped can be stale. The
[interface chapter](interface.md) describes how the page uses those two facts.

## Freshness and authority

Freshness is a property of the display, not a mutation of the records. When the connection is
not live, the page keeps the last accepted snapshot as context but marks amounts unavailable
and blocks actions that would create commercial effects. It does not invent a "stale" version
of a contract or cancel a nomination. The authority's state exists independently of whether
this page is currently receiving it.

The views implement the masking and blocking rules from `app/model/commercial-view.js` and
`app/model/portfolio-view.js`. A view receives a connection status and returns `actionable`
flags and null amounts where appropriate. The components render those decisions. A disabled
button is not the enforcement: the authority checks every command when it arrives, and its
answer is authoritative even if a view was driven by a stale or malformed connection.

## Commands and results

A command is a typed object with parameters and an instruction identifier. The page sends it
through the feed as a request and waits for a result. The simulation worker processes
requests and posts back a result correlated with the request identifier, while also emitting
the updated snapshot. A result with no matching request, an error message or a malformed
response does not change the local commercial state.

The authority's idempotency is keyed by the command identifier, not by the request's
transport-level identifier. A transport retry sends the same command identifier; the
authority returns the stored result. A new user action gets a new identifier, even if it has
the same parameters, because two deliberate nominations or accepts are different
instructions. The history retains the identifier, so a duplicate can be recognised in the
audit as a duplicate rather than a second agreement.

## Validation

Validation happens at several levels.

**Envelope validation** checks that a message is a snapshot of the expected shape before the
page accepts it. A message that is missing required collections or has an invalid type is not
allowed to replace a good snapshot. The feed's contract module in `app/feed/contract.js`
defines the connection states and snapshot predicates used by the page.

**Commercial validation** checks the records that make up the book: contracts, policies,
nominations, offers, bids, agreements, deliveries and ledger entries. It checks internal
consistency as well as shape. A nomination must refer to an existing cargo and contract; its
role must match the contract's side and kind; a policy that names a chooser must name a set
that supports a choice; energy quantities must be finite and within the contract's tolerance;
a settlement must refer to evidence that exists. The validator returns a list of problems
rather than silently repairing the record.

**Invariant checks** test properties that must hold across the book, such as no cargo having
two live nominations in the same role, no contract being over-covered by live nominations
beyond tolerance, reserved or committed energy not exceeding the same cargo's available
energy, and a delivery being recognised at most once. Unit tests run these checks after
scripted sequences as well as validating individual snapshots. The checks are also useful
during development for finding a command that made an impossible state rather than merely
failing to render one.

## Schema versions and replay

The commercial sub-schema has a version. Version 2 introduced the contract kinds, policies,
nominations, offers, scenario events, delivery settlements and ledger entries described in the
[commercial chapter](commercial.md). Version 1 records remain readable and replayable: the
older reducer and validator path is kept so that stored scripts and snapshots produce the same
results as before. Version 2 commands cannot act on a version 1 snapshot, and the version is
part of the record rather than inferred from which fields happen to be present.

This is a deliberately conservative approach to a deterministic system. Changing the meaning
of an old event would change every replay that contains it, including a branch whose parent was
recorded under the old rules. A new version can add fields and rules while the old path stays
fixed. The snapshot envelope version does not have to change when the commercial sub-schema
does, because the envelope and the commercial record have separate compatibility contracts.

The command and event history is the input to replay. Replaying a sequence at their recorded
simulation times must reproduce the same snapshot, including the same rejections and the same
blocks. The test suite checks this for the command sequences that create and release
nominations, confirm spot sales and settle deliveries. It is the same property that lets a
branch be verified by replaying its prefix.

## What validation cannot prove

A validator can show that a snapshot is internally consistent and that a command respected
the rules. It cannot show that the rules are a good description of a real LNG contract or that
the scenario inputs are realistic. Those are questions for the specifications and provenance,
not for a schema check. Separating structural correctness from model validity keeps the tests
meaningful: a valid snapshot can still be an assumption-laden simulation, and the app says so
in the interface and in this book.
