"""Period selection on synthetic office inventories. No remote storage access."""

import unittest

from portal.market import choose_period, file_day


class PeriodTests(unittest.TestCase):
    def setUp(self):
        self.full = {"A", "B"}
        self.runs = {"20261112": {".xlsx": self.full | {"summary"}, ".csv": self.full}}
        self.snapshots = dict.fromkeys(("20260930", "20261031", "20261110", "20261130"), self.full)
        self.periods = {("2026-06-01", "2026-11-30"): self.full}

    def selected(self):
        return choose_period(self.runs, self.snapshots, self.periods)

    def test_latest_complete_including_year_change(self):
        self.runs["20270108"] = {".xlsx": self.full, ".csv": self.full}
        self.snapshots.update({"20261231": self.full, "20270131": self.full})
        self.periods["2026-08-01", "2027-01-31"] = self.full
        day, dates, window, pending = self.selected()
        self.assertEqual(day, "20270108")
        self.assertEqual(dates, ["20261110", "20261130", "20261231", "20270131"])
        self.assertEqual(window[1], "2027-01-31")
        self.assertFalse(pending)

    def test_incomplete_assignment_or_window(self):
        self.runs["20261212"] = {".xlsx": self.full, ".csv": {"A"}}
        self.snapshots["20261231"] = self.full
        self.periods["2026-07-01", "2026-12-31"] = {"A"}
        self.assertEqual(self.selected()[0], "20261112")
        self.assertEqual(self.selected()[1][-1], "20261130")
        self.assertTrue(self.selected()[3])

    def test_ambiguous_and_missing(self):
        self.periods["2026-01-01", "2026-11-30"] = self.full
        with self.assertRaises(ValueError):
            self.selected()
        self.periods.clear()
        with self.assertRaises(ValueError):
            self.selected()

    def test_date(self):
        self.assertEqual(file_day("区域/样本20270228.xlsx"), "20270228")
        self.assertFalse(file_day("20270229.csv"))
