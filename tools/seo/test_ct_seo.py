import json, os, sys, tempfile, unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import ct_seo as s


def ms(day):
    return f"/Date({day * 86400000})/"


class Tests(unittest.TestCase):
    def test_date_offset(self):
        self.assertEqual(s.bing_date("/Date(1735542000000-0800)/"), "2024-12-29")
        self.assertIsNone(s.bing_date(None))

    def test_demand_sums_four_weeks_and_no_data_is_not_zero(self):
        rows = [{"Date": ms(20000 + 7 * i), "Impressions": 10 if i < 4 else 20, "BroadImpressions": 50} for i in range(8)]
        with mock.patch.object(s, "bing", return_value=rows):
            d = s.bing_demand("x", "us", "en-US")
        self.assertEqual((d["exact_4wk"], d["broad_4wk"], d["change_vs_prior_4wk_pct"]), (80, 200, 100))
        with mock.patch.object(s, "bing", return_value=[]):
            self.assertEqual(s.bing_demand("x", "us", "en-US"), {"weeks": 0})

    def test_position_is_weighted_by_impressions(self):
        rows = [{"Query": "q", "Date": ms(20000), "Impressions": 1, "Clicks": 0, "AvgImpressionPosition": 10},
                {"Query": "q", "Date": ms(20007), "Impressions": 3, "Clicks": 1, "AvgImpressionPosition": 2}]
        with mock.patch.object(s, "bing", return_value=rows):
            self.assertEqual(s.bing_queries()["rows"]["q"], {"impressions": 4, "clicks": 1, "position": 4.0})

    def test_old_reports_across_a_gap_and_site_lookups_are_left_out(self):
        rows = [{"Query": q, "Date": ms(d), "Impressions": 5, "Clicks": 0, "AvgImpressionPosition": 2}
                for q, d in (("old", 20000), ("new", 20200), ("new", 20221), ("x site:a.com", 20221))]
        with mock.patch.object(s, "bing", return_value=rows):
            self.assertEqual(s.bing_queries()["rows"], {"new": {"impressions": 10, "clicks": 0, "position": 2.0}})

    def test_empty_link_list_is_unavailable(self):
        with mock.patch.object(s, "bing", return_value={"Links": [], "TotalPages": 0}):
            self.assertRaises(s.SourceError, s.bing_links)

    def test_failed_pull_is_not_saved_and_movement_sign(self):
        with tempfile.TemporaryDirectory() as t, mock.patch.object(s, "HOME", Path(t)):
            h = Path(t, "history"); h.mkdir()
            (h / "rank-google-2026-01-01.json").write_text(json.dumps(
                {"to": "2026-01-01", "rows": {"a": {"position": 9}, "gone": {"position": 3}}}))
            now = {"from": "x", "to": "y", "rows": {"a": {"impressions": 5, "clicks": 1, "position": 4}}}
            with mock.patch.object(s, "gsc_queries", return_value=now), \
                 mock.patch.object(s, "bing_queries", side_effect=s.SourceError("down")):
                out = s.cmd_rankings(mock.Mock(no_save=False, limit=30))
            self.assertEqual(out["google"]["rows"][0]["moved_up"], 5)
            self.assertEqual(out["google"]["lost"], ["gone"])
            self.assertEqual(out["bing"], {"unavailable": "down"})
            self.assertFalse(list(h.glob("rank-bing-*")))

    def test_error_never_leaks_key(self):
        with mock.patch.dict(os.environ, {"BING_WEBMASTER_API_KEY": "SECRET"}), \
             mock.patch.object(s, "http_json", side_effect=OSError("SECRET")):
            with self.assertRaises(s.SourceError) as e:
                s.bing("GetUserSites")
        self.assertNotIn("SECRET", str(e.exception))

    def test_planner_ranges(self):
        r = s.planner_ranges("/mnt/project-files/skills/keyword-brief/niche-shortlist.json") if os.path.exists(
            "/mnt/project-files/skills/keyword-brief/niche-shortlist.json") else None
        if r is None:
            self.skipTest("no shortlist here")
        self.assertEqual(r["superheat calculator"], "1K-10K")
        self.assertIn("manual j", r)
        self.assertNotIn("lennox", r)
        self.assertNotIn("furnace/heat pump error codes", r)


if __name__ == "__main__":
    unittest.main()
