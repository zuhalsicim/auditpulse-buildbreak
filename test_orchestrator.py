import unittest

from orchestrator import analyze_sql, run_build_break_pipeline


class BuildBreakOrchestratorTests(unittest.TestCase):
    def test_pipeline_emits_convex_payload_and_catches_divergence_and_quantum_drift(self):
        posted = []
        res = run_build_break_pipeline(
            repo="zuhalsicim/qec-lindblad-audit",
            source_url="https://github.com/zuhalsicim/qec-lindblad-audit",
            metrics={
                "val_loss": [0.4, 0.5, 0.9],
                "grad_norm": [1.0, float("nan")],
                "density_trace": [1.0, 0.98],
                "rho_min_eig": [0.01, -0.005],
            },
            convex_post=posted.append,
            env={
                "DAYTONA_API_KEY": "d",
                "ANCHORBROWSER_API_KEY": "a",
                "FIRECRAWL_API_KEY": "f",
                "ASSEMBLYAI_API_KEY": "as",
                "SUPERMEMORY_API_KEY": "sm",
                "SENTRY_DSN": "https://s.invalid/1",
            },
        )
        self.assertEqual(res.status, "failed")
        self.assertEqual(len(posted), 1)
        self.assertEqual(
            posted[0]["partnerStack"],
            ["convex", "firecrawl", "daytona", "assemblyai", "supermemory", "sentry", "anchorbrowser"],
        )
        codes = {f["code"] for f in posted[0]["findings"]}
        self.assertEqual(codes, {"DIVERGENCE", "NON_FINITE", "LINDBLAD_TRACE_DRIFT", "POSITIVITY_VIOLATION"})
        sarif = res.to_sarif()
        self.assertEqual(sarif["version"], "2.1.0")
        self.assertEqual(len(sarif["runs"][0]["results"]), 4)

    def test_sql_3vl_rules_catch_traps_and_skip_update_set_null(self):
        sql = """
        SELECT c.id FROM customers c WHERE c.id NOT IN (SELECT o.customer_id FROM orders o);
        SELECT l.id FROM lhs l LEFT JOIN rhs r ON l.k = r.k WHERE r.val = 99;
        SELECT a FROM t WHERE a IS DISTINCT FROM b;
        SELECT y FROM r WHERE y = NULL;
        UPDATE r SET y = NULL WHERE id = 1;
        """
        findings = analyze_sql(sql)
        codes = [f.code for f in findings]
        self.assertIn("RULE01_NOT_IN_NULLABLE", codes)
        self.assertIn("RULE05_OUTER_JOIN_WHERE", codes)
        self.assertIn("RULE15_IS_DISTINCT_FROM", codes)
        self.assertEqual(codes.count("RULE16_EQ_NULL"), 1)

    def test_clean_run_passes(self):
        res = run_build_break_pipeline(
            repo="zuhalsicim/int4-gemv-cuda",
            source_url="https://github.com/zuhalsicim/int4-gemv-cuda",
            metrics={"rel_err": [0.02, 0.01, 0.005], "density_trace": [1.0, 1.00001]},
            sql_text="UPDATE r SET y = NULL WHERE id = 1; SELECT COUNT(*) FROM orders;",
            convex_post=lambda _: None,
            env={},
        )
        self.assertEqual(res.status, "passed")
        self.assertEqual(res.findings, [])


if __name__ == "__main__":
    unittest.main()
