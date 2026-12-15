# UI state management

The core session owns the voyage. Every voyage fact on the page is a reading of a snapshot
the core returned; the page owns only intent, presentation and the bookkeeping of requests,
and it complements no voyage fact itself.

This page is normative. A clause with a stable ID is observable behaviour enforced by the
named test. `MUST` states an invariant; the surrounding prose explains it. The browser is a
single state object in `app/main.js`, pure decisions about that state in
`app/ui-state.js`, and effects in that same file and the worker. There is no second store
and no reducer.

## Authority

### OWN-1 · The core owns the voyage

The page MUST NOT calculate cargo value, destination flexibility, boil-off cost, a physical
ledger, a market price or a feasible action. Those are fields of the last confirmed core
snapshot. A figure the core did not mark current is not a valuation of the displayed
position.

### OWN-2 · Controls are intent, not voyage state

The market controls are a draft. Changing one MUST affect only a voyage started afterwards;
it MUST NOT alter the displayed result or the configuration that result describes. The
configuration is captured when a voyage starts and travels with its result.

## State

The page has five state classes, each with one owner.

| Class | Contents | Owner | Rule |
| --- | --- | --- | --- |
| Voyage result | A core snapshot, its voyage identity and captured configuration | Core, cached by the page | Accepted whole, never patched or completed |
| Intent | Control draft, seed, captured configuration, desired playback | The page | A draft affects only the next start |
| Presentation | Map view, speed, displayed error | The page | Never voyage authority |
| Operation | Current voyage identity and at most one in-flight operation | The page | Bookkeeping, not business state |
| Derived display | Busy, command availability, freshness, playback running | Computed each render | Never stored beside its inputs |

### ST-1 · A result belongs to one voyage

A voyage result MUST be tagged with the voyage identity it was returned for. A result from
another identity MUST NOT be displayed or applied as the current voyage.

### ST-2 · Availability is derived

Whether a command is available MUST be computed from the current result, the operation
record and the unconfirmed flag. A separate stored `busy`, enabled or freshness flag MUST
NOT exist.

### ST-3 · Desired playback is intent

Whether the user wants the voyage to play is intent. Whether a timer is running MUST be
derived from that intent and whether the voyage can advance now. A timer handle is a
resource, not state.

## Commands and effects

Only `start`, `value`, `advance` and `choose` change the core session. `snapshot` reads it.
A user command may issue one of these effects or only change page state.

| Command | Precondition | Effect | Consequence |
| --- | --- | --- | --- |
| Change a market control | Case loaded | Capture the draft and `start` a new voyage | Replaces the voyage immediately |
| Reset | Case loaded | Capture the current draft and `start` the same voyage | Replaces the voyage immediately |
| New outcome | Case loaded | Advance the seed, then capture and `start` | Replaces the voyage immediately |
| Play / Pause | Play needs a sailing voyage that can advance | Set desired playback | No core effect |
| Step | No operation, sailing voyage, confirmed result | Clear desired playback and `advance` one tick | Pauses |
| Value now | No operation, confirmed result | Clear desired playback and `value` | Pauses |
| Choose | No operation, current valuation at a decision | `choose`, then `value` | Leaves desired playback unchanged |
| View, speed | Always | Set presentation | No core effect |

A valuation following a mutation is part of the same operation, not a second operation.

### CMD-1 · Four effects

The worker MUST accept only `start`, `value`, `advance`, `choose` and the read `snapshot`.
No other message may change the session.

### CMD-2 · Only eligible commands start work

`advance` MUST require a confirmed sailing voyage and no operation. `choose` MUST require a
confirmed decision with a current valuation and no operation. `value` MUST require a
confirmed result and no operation. An ineligible command MUST do nothing.

### CMD-3 · Choosing preserves playback intent

Choosing an action MUST NOT itself start or stop sailing. A choice made while playing
continues when the new leg is ready; one made while paused stays paused.

### CMD-4 · Step and Value now pause

Step and Value now MUST clear desired playback before they begin. Timing already scheduled
MUST be discarded.

## Voyage replacement

A control change, Reset and New outcome replace the voyage. They are always available once
the case has loaded, including while an operation is in flight.

### NEW-1 · Replacement is immediate

Replacement MUST give the page a new voyage identity before the worker answers, discard the
displayed result, clear desired playback and cancel timers. The new voyage takes effect
when its `start` reaches the worker, not when an older operation happens to finish.

### NEW-2 · Replacement captures intent

Reset MUST use the current draft and seed. New outcome MUST change the seed first. A
control change MUST use the new draft. None of them restores the case defaults.

### NEW-3 · Controls never retrofit a voyage

A control change MUST NOT be sent to the running session. The only way a control affects a
voyage is through the configuration captured when that voyage starts.

## Operations and information

### OP-1 · One operation per voyage

A voyage MUST have at most one operation in flight. Advance, choose and valuation MUST NOT
overlap one another. Controls that only change presentation or intent remain available.

### OP-2 · Supersession is not cancellation

A replacement may arrive during an operation. That operation MAY finish in the worker. Its
result MUST be discarded, it MUST NOT issue a follow-up effect, and it MUST NOT clear the
operation that superseded it. There is no cancel effect in the core.

### OP-3 · The worker serializes session commands

The worker MUST execute session commands one at a time in receipt order, including while
the WASM module is starting. A replacement `start` is therefore queued behind abandoned
work, never interleaved with it. The page MUST NOT rely on message timing for that order.

## Display

### DISP-1 · Valuation is current or absent

A valuation MUST be presented only when the snapshot marks it current. If the snapshot has
no valuation, or its valuation predates the displayed revision, the valuation is absent.

### DISP-2 · Every economic panel uses one rule

Cargo value, option value and every comparison panel MUST use the same valuation rule. When
the valuation is absent, each MUST show absence, not an older number and not a mixture of
current physical facts with stale economics. The physical ledger, clock, map and market
prices are fields of the confirmed snapshot and remain visible.

### DISP-3 · Pending work does not authorize action

While an operation is pending, an older coherent snapshot MAY remain visible, marked by
the live status. Commands that would start another operation MUST be unavailable until it
ends.

## Failure

### ERR-1 · A failed valuation leaves the voyage usable

A failed `value` MUST leave the confirmed result and physical voyage usable. Only the
valuation is missing. The error MUST be displayed and valuation or navigation retried.

### ERR-2 · A failed mutation is unknown until read back

A failed `advance` or `choose` MAY have changed the session before the error. The last
confirmed result MUST be marked unconfirmed, further mutations MUST be blocked, and a
`snapshot` MUST be read before presenting the new confirmed state. The page MUST NOT infer
that the voyage rolled back.

### ERR-3 · A failed start awaits replacement

A failed `start` does not establish which voyage the worker now holds. The page MUST clear
the result, block commands and wait for another replacement; it MUST NOT adopt the next
snapshot as the failed voyage.

## Persistence

### PERS-1 · Reload restores nothing

No draft, seed, result, view, speed or operation MUST persist across reload. The page MUST
NOT use local storage, session storage, URL state, history or cross-tab coordination.

## What this does not cover

The physical and financial model, command timing, worker protocol errors, layout,
accessibility and the choice of visual controls are specified elsewhere. A future live data
feed supplies market inputs to the core; it does not add a second owner of voyage state to
the page.

## Traceability

Clause headings and this table must name the same set. The checker in
`scripts/check-state-spec.mjs` requires every implementation symbol and test name below to
exist.

| Clause | Implementation | Test |
| --- | --- | --- |
| OWN-1 | `app/ui-state.js#currentValuation` | `tests/ui-state.test.mjs#a missing or stale valuation is never used` |
| OWN-2 | `app/ui-state.js#captureConfiguration` | `tests/ui-state.test.mjs#capturing configuration isolates a voyage from later draft edits` |
| ST-1 | `app/ui-state.js#snapshotOf` | `tests/ui-state.test.mjs#a superseded result is rejected` |
| ST-2 | `app/ui-state.js#canAdvance` | `tests/ui-state.test.mjs#one operation excludes another mutation or valuation` |
| ST-3 | `app/ui-state.js#shouldRunPlayback` | `tests/ui-state.test.mjs#desired playback survives a phase change but not a replacement` |
| CMD-1 | `app/worker.js#handle` | `tests/browser/mvp.spec.js#plays the default reference voyage through reveal and delivery` |
| CMD-2 | `app/ui-state.js#canChoose` | `tests/ui-state.test.mjs#choosing needs a current valuation of a decision` |
| CMD-3 | `app/main.js#chooseAction` | `tests/browser/mvp.spec.js#plays the default reference voyage through reveal and delivery` |
| CMD-4 | `app/main.js#refreshValue` | `tests/browser/mvp.spec.js#plays the default reference voyage through reveal and delivery` |
| NEW-1 | `app/main.js#replaceVoyage` | `tests/browser/mvp.spec.js#a market control replaces the voyage and stops playback` |
| NEW-2 | `app/main.js#wireControls` | `tests/browser/mvp.spec.js#steps, resets, changes the outcome and restarts on a market control` |
| NEW-3 | `app/ui-state.js#captureConfiguration` | `tests/ui-state.test.mjs#capturing configuration isolates a voyage from later draft edits` |
| OP-1 | `app/ui-state.js#canValue` | `tests/ui-state.test.mjs#one operation excludes another mutation or valuation` |
| OP-2 | `app/ui-state.js#mayAcceptResult` | `tests/ui-state.test.mjs#a superseded result is rejected` |
| OP-3 | `app/serial-queue.js#serialQueue` | `tests/ui-state.test.mjs#worker queue executes commands in receipt order` |
| DISP-1 | `app/ui-state.js#valuationStatus` | `tests/ui-state.test.mjs#a missing or stale valuation is never used` |
| DISP-2 | `app/ui-state.js#currentValuation` | `tests/browser/mvp.spec.js#steps, resets, changes the outcome and restarts on a market control` |
| DISP-3 | `app/main.js#renderStatus` | `tests/browser/mvp.spec.js#rapid steps issue one advance` |
| ERR-1 | `app/main.js#failRead` | `tests/browser/mvp.spec.js#a failed mutation is read back and a failed start waits for replacement` |
| ERR-2 | `app/main.js#recoverFromMutation` | `tests/browser/mvp.spec.js#a failed mutation is read back and a failed start waits for replacement` |
| ERR-3 | `app/main.js#failMutation` | `tests/browser/mvp.spec.js#a failed mutation is read back and a failed start waits for replacement` |
| PERS-1 | `app/main.js#state` | `tests/browser/mvp.spec.js#reload restores no voyage or presentation state` |
