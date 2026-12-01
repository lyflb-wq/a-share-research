import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
import pandas as pd
import history_database as hd


class FakeResult:
    error_code = "0"
    error_msg = ""
    fields = ["code", "code_name", "type", "status"]

    def __init__(self, rows):
        self.rows = iter(rows)

    def next(self):
        try:
            self.current = next(self.rows)
            return True
        except StopIteration:
            return False

    def get_row_data(self):
        return self.current


class FakeBaoStock:
    def query_stock_basic(self):
        return FakeResult([
            ["sh.600000", "浦发银行", "1", "1"],
            ["sz.300001", "特锐德", "1", "1"],
            ["sh.688001", "科创样本", "1", "1"],
            ["sz.000001", "平安银行", "1", "1"],
            ["sh.600002", "退市样本", "1", "0"],
        ])


def test_universe_handles_missing_ipo_date_and_filters_board_scope():
    universe = hd.get_universe(FakeBaoStock())
    assert list(universe["code"]) == ["sh.600000", "sh.600002", "sz.000001", "sz.300001"]
    assert universe["ipo_date"].isna().all()
    assert universe.loc[universe["code"] == "sh.600002", "listing_status"].iloc[0] == "0"


def test_duckdb_schema_and_incremental_batch_selection(tmp_path, monkeypatch):
    monkeypatch.setattr(hd, "STORE", tmp_path)
    monkeypatch.setattr(hd, "DB_PATH", tmp_path / "test.duckdb")
    con = hd.connect()
    try:
        universe = pd.DataFrame([
            {"code": "sh.600000", "code_name": "浦发银行", "ipo_date": None, "listing_status": "1"},
            {"code": "sz.000001", "code_name": "平安银行", "ipo_date": None, "listing_status": "1"},
            {"code": "sh.600001", "code_name": "邮信银行", "ipo_date": None, "listing_status": "1"},
        ])
        batch = hd.select_batch(con, universe, 2)
        assert [row.code for row in batch] == ["sh.600000", "sh.600001"]
        con.execute(
            "INSERT INTO sync_state (code, stock_name, last_trade_date, status) VALUES (?, ?, ?, ?)",
            ["sh.600000", "浦发银行", "2026-11-30", "ok"],
        )
        batch = hd.select_batch(con, universe, 2)
        assert "sh.600000" not in [row.code for row in batch]
        assert con.execute("SELECT count(*) FROM daily_bars").fetchone()[0] == 0
    finally:
        con.close()



class FakeValuationBaoStock:
    def query_history_k_data_plus(self, code, fields, **kwargs):
        assert "peTTM" in fields and "pbMRQ" in fields
        result = FakeResult([
            ["2026-11-30", code, "12.5", "10.2", "1.1", "2.3", "3.4", "0.8", "1", "0"],
        ])
        result.fields = ["date", "code", "close", "peTTM", "pbMRQ", "psTTM",
                         "pcfNcfTTM", "turn", "tradestatus", "isST"]
        return result


def test_valuation_snapshots_are_stored_separately(tmp_path, monkeypatch):
    monkeypatch.setattr(hd, "STORE", tmp_path)
    monkeypatch.setattr(hd, "DB_PATH", tmp_path / "test.duckdb")
    con = hd.connect()
    try:
        row = SimpleNamespace(code="sh.600000", ipo_date=None)
        count = hd.fetch_valuation(FakeValuationBaoStock(), con, row)
        assert count == 1
        saved = con.execute(
            "SELECT pe_ttm, pb_mrq, ps_ttm, pcf_ncf_ttm, trade_status, is_st "
            "FROM valuation_daily WHERE code = ?", ["sh.600000"]
        ).fetchone()
        assert saved == (10.2, 1.1, 2.3, 3.4, "1", "0")
        assert con.execute("SELECT count(*) FROM daily_bars").fetchone()[0] == 0
    finally:
        con.close()



def test_batch_prioritizes_active_listings_and_backs_off_recent_failures(tmp_path, monkeypatch):
    monkeypatch.setattr(hd, "STORE", tmp_path)
    monkeypatch.setattr(hd, "DB_PATH", tmp_path / "test.duckdb")
    con = hd.connect()
    try:
        universe = pd.DataFrame([
            {"code": "sh.600000", "code_name": "正常上市", "ipo_date": None, "listing_status": "1"},
            {"code": "sh.600001", "code_name": "退市证券", "ipo_date": None, "listing_status": "0"},
            {"code": "sz.000001", "code_name": "正常上市2", "ipo_date": None, "listing_status": "1"},
        ])
        con.execute(
            "INSERT INTO sync_state (code, stock_name, last_sync, status) VALUES (?, ?, current_timestamp, ?)",
            ["sh.600000", "正常上市", "error: network timeout"],
        )
        batch = hd.select_batch(con, universe, 1)
        selected = [row.code for row in batch]
        assert "sh.600000" not in selected
        assert "sz.000001" in selected
        assert "sh.600001" not in selected
    finally:
        con.close()
