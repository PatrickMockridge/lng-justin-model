"""Value the demonstration cargo across a range of destination spreads.

This script sends market controls to the same core the browser uses. It contains no
valuation or voyage arithmetic.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path

from justin import VoyageSession

ROOT = Path(__file__).resolve().parent.parent
CASE_PATH = ROOT / "cases" / "demo.json"


def start_for(template: dict, spread: float) -> dict:
    document = copy.deepcopy(template)
    document["market_controls"]["spread_per_j"] = spread * 1e-9
    return document


def main() -> None:
    template = json.loads(CASE_PATH.read_text())
    print("Spread ($/GJ) | Cargo value ($m) | Option value ($m) | Selected voyage")
    print("--------------|------------------|-------------------|----------------")

    for spread in (0.0, 1.0, 2.0, 3.0, 4.0):
        session = VoyageSession(start_for(template, spread))
        result = session.value()
        valuation = result["valuation"]
        selected = valuation["decision"]["selected"]
        voyage = selected["action"]["next_location"] if selected else "sell"
        option = valuation["option"]
        print(
            f"{spread:13.1f} | "
            f"{option['full'] / 1e6:16.2f} | "
            f"{option['flexibility'] / 1e6:18.2f} | {voyage}"
        )


if __name__ == "__main__":
    main()
