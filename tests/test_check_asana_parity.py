import copy
import io
import json
from contextlib import redirect_stdout
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from tools import check_asana_parity


class ParityTests(unittest.TestCase):
    def setUp(self):
        self.baseline = {"updated": "2026-01-01", "source": "baseline",
                         "clients": [{"client": "synthetic client", "targeting": {"geo": "area"},
                                      "orders": [{"note": "sensitive annotation",
                                                  "lines": [{"amt": 987654, "t": "Meta"}]}]}]}
        self.candidate = copy.deepcopy(self.baseline)
        self.candidate.update(updated="2026-01-02", source="candidate")
        self.limited = check_asana_parity.strip_money("asana", self.candidate)

    def run_parity(self):
        with TemporaryDirectory() as temp:
            paths = []
            for name, obj in (("baseline", self.baseline), ("candidate", self.candidate),
                              ("limited", self.limited)):
                path = Path(temp) / f"{name}.json"
                path.write_text(json.dumps(obj), encoding="utf-8")
                paths.append(str(path))
            buf = io.StringIO()
            with redirect_stdout(buf):
                result = check_asana_parity.main(paths)
        msg = buf.getvalue()
        for value in ("987654", "sensitive annotation", "synthetic client"):
            self.assertNotIn(value, msg)
        return result, msg

    def test_run_metadata_can_differ(self):
        self.assertEqual(self.run_parity()[0], 0)

    def test_candidate_change_fails_closed(self):
        self.candidate["clients"][0]["orders"][0]["lines"][0]["amt"] += 1
        self.assertIn("differs from baseline", self.run_parity()[1])

    def test_limited_investment_fails_closed(self):
        self.limited = copy.deepcopy(self.candidate)
        self.assertIn("contains investment lines or order notes", self.run_parity()[1])

    def test_limited_targeting_change_fails_closed(self):
        self.limited = copy.deepcopy(self.limited)
        self.limited["clients"][0]["targeting"]["geo"] = "another area"
        self.assertIn("differs from the dashboard", self.run_parity()[1])

    def test_duplicate_clients_fail_closed(self):
        self.candidate["clients"].extend(self.candidate["clients"])
        self.assertIn("invalid extract", self.run_parity()[1])


if __name__ == "__main__":
    unittest.main()
