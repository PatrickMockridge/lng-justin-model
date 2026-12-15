"""Python access to the Justin core.

The extension does the valuation. This package only converts between Python objects
and the JSON case and result documents both bindings use.
"""

from __future__ import annotations

import json
from typing import Any

from ._justin import VoyageSession as _VoyageSession
from ._justin import decide as _decide
from ._justin import evaluate as _evaluate
from ._justin import marginal_bog_value as _marginal_bog_value


def _document(case: str | dict[str, Any]) -> str:
    if isinstance(case, str):
        return case
    return json.dumps(case, separators=(",", ":"))


def evaluate(case: str | dict[str, Any]) -> dict[str, Any]:
    """Value a case, with the selected action, its ledger and destination flexibility."""
    return json.loads(_evaluate(_document(case)))


def decide(case: str | dict[str, Any]) -> dict[str, Any]:
    """Return the decision at the current state without the flexibility comparison."""
    return json.loads(_decide(_document(case)))


def marginal_bog_value(case: str | dict[str, Any]) -> float:
    """Value one more mole of boil-off at the current state, in money per mole."""
    return float(_marginal_bog_value(_document(case)))


class VoyageSession:
    """A voyage owned by the core, advanced by commands and reported as snapshots."""

    def __init__(self, start: str | dict[str, Any]) -> None:
        self._session = _VoyageSession(_document(start))

    def advance(self, ticks: int) -> dict[str, Any]:
        return json.loads(self._session.advance(int(ticks)))

    def choose(self, action: str | dict[str, Any]) -> dict[str, Any]:
        return json.loads(self._session.choose(_document(action)))

    def value(self) -> dict[str, Any]:
        return json.loads(self._session.value())

    def snapshot(self) -> dict[str, Any]:
        return json.loads(self._session.snapshot())


__all__ = ["VoyageSession", "decide", "evaluate", "marginal_bog_value"]
