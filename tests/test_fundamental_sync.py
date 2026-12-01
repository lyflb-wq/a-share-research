from src.fundamental_sync import build_company_evidence, first_value

def test_first_value_preserves_zero_and_unknown():
    assert first_value({"A": 0}, ("A",)) == (0, "A")
    assert first_value({}, ("A",)) == (None, None)

def test_company_evidence_keeps_raw_units_and_financial_sector_special_case():
    raw = [
        {"REPORT_DATE":"2026-09-30","NOTICE_DATE":"2026-10-25","statement_type":"资产负债表",
         "TOTAL_ASSETS":1000,"TOTAL_LIABILITIES":900},
        {"REPORT_DATE":"2026-09-30","NOTICE_DATE":"2026-10-25","statement_type":"利润表",
         "OPERATE_INCOME":100,"PARENT_NETPROFIT":10,"PARENT_NETPROFIT_YOY":12.5},
        {"REPORT_DATE":"2026-09-30","NOTICE_DATE":"2026-10-25","statement_type":"现金流量表",
         "NETCASH_OPERATE":20},
    ]
    official={"status":"found","pdf_url":"https://static.cninfo.com.cn/test.pdf"}
    bank=build_company_evidence("600015","华夏银行",raw,official,"2026-12-01T00:00:00+00:00")
    assert bank["report_date"]=="2026-09-30"
    assert bank["derived_ratios"]["liabilities_to_assets"]["value"] is None
    assert bank["statements"]["利润表"]["metrics"]["parent_net_profit"]["raw_value"]==10
    assert bank["statements"]["利润表"]["metrics"]["parent_net_profit_yoy"]["raw_value"]==12.5
    assert bank["verification_summary"]["financial_values_cross_checked_to_pdf"] is False
    industrial=build_company_evidence("600089","特变电工",raw,official,"2026-12-01T00:00:00+00:00")
    assert industrial["derived_ratios"]["liabilities_to_assets"]["value"]==0.9
    assert industrial["provider_unit_status"].startswith("unverified")

def test_history_preserves_multiple_periods_and_cumulative_warning():
    from src.fundamental_sync import build_history
    raw = []
    for period, revenue in [("2025-09-30", 300), ("2025-12-31", 420), ("2026-03-31", 110)]:
        for statement in ("资产负债表", "利润表", "现金流量表"):
            row = {"REPORT_DATE": period, "NOTICE_DATE": period, "statement_type": statement}
            if statement == "利润表":
                row["OPERATE_INCOME"] = revenue
            raw.append(row)
    history = build_history(raw)
    assert [x["report_date"] for x in history] == ["2025-09-30", "2025-12-31", "2026-03-31"]
    assert history[0]["statements"]["利润表"]["metrics"]["operating_revenue"]["raw_value"] == 300
