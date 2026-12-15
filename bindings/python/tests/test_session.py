from __future__ import annotations

import copy
import json
import math
import unittest
from pathlib import Path

from justin import VoyageSession

ROOT = Path(__file__).resolve().parents[3]
DEMO = json.loads((ROOT / "cases" / "demo.json").read_text())


class ReferenceSessionTest(unittest.TestCase):
    def assert_close(self, actual: float, expected: float, tolerance: float = 1.0e-4) -> None:
        self.assertTrue(
            math.isclose(actual, expected, rel_tol=tolerance, abs_tol=1.0),
            f"{actual} is not within {tolerance} of {expected}",
        )

    def test_reference_case_and_zero_spread(self) -> None:
        session = VoyageSession(DEMO)
        valued = session.value()
        option = valued["valuation"]["option"]
        selected = valued["valuation"]["decision"]["selected"]["action"]
        self.assert_close(option["full"], 45_085_135.8)
        self.assert_close(option["flexibility"], 11_229_032.4)
        self.assertEqual(selected["next_location"], "junction")

        session.choose(selected)
        session.value()
        at_junction = session.advance(4)
        self.assertEqual(at_junction["phase"], "decision")
        self.assertEqual(at_junction["revealed"]["node"], 1)
        self.assertAlmostEqual(
            at_junction["ledger"]["bog_generated_moles"], 12_769_235.2, delta=10_000.0
        )

        junction = session.value()
        hub = junction["valuation"]["decision"]["selected"]["action"]["next_location"]
        self.assertEqual(hub, "hub_a")

        zero = copy.deepcopy(DEMO)
        zero["market_controls"]["spread_per_j"] = 0.0
        zero_session = VoyageSession(zero)
        zero_value = zero_session.value()["valuation"]
        self.assert_close(zero_value["option"]["full"], 33_856_103.4)
        self.assert_close(zero_value["option"]["flexibility"], 0.0, tolerance=1.0e-10)
        self.assertEqual(
            zero_value["decision"]["selected"]["action"]["next_location"], "hub_a"
        )

    def test_the_other_seed_reveals_the_other_branch(self) -> None:
        start = copy.deepcopy(DEMO)
        start["seed"] = 1
        session = VoyageSession(start)
        valued = session.value()
        selected = valued["valuation"]["decision"]["selected"]["action"]
        session.choose(selected)
        at_junction = session.advance(4)
        self.assertEqual(at_junction["revealed"]["node"], 2)
        junction = session.value()
        self.assertEqual(
            junction["valuation"]["decision"]["selected"]["action"]["next_location"],
            "hub_b",
        )


if __name__ == "__main__":
    unittest.main()
