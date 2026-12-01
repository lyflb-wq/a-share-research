import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src"))
import pandas as pd
from scanner import evaluate, mainboard, normalize_spot
from market import summarize_market, normalize_index_code, index_snapshot, industry_snapshot
from tracking import forward_metrics

def test_mainboard_and_chinext_filter():
    assert mainboard("600000") and mainboard("002001")
    assert mainboard("300001") and mainboard("301001")
    assert not mainboard("688001") and not mainboard("430001")

def test_market_breadth():
    d=pd.DataFrame({"涨跌幅":[2,-1,0,5,-4,1]})
    s=summarize_market(d)
    assert s["up_ratio"]==0.5 and s["regime"]=="中性/分化"

def test_evaluate_insufficient():
    assert evaluate(pd.DataFrame({"close":[1,2],"volume":[1,2]})) is None

def test_forward_metrics():
    result=forward_metrics([10,10,11,9,12,11],0,4)
    assert result is not None and round(result["forward_return"],3)==0.2
    assert round(result["net_forward_return"],3)==0.198
    assert result["round_trip_cost_rate"] == 0.002
    assert round(result["max_drawdown"],3)==-0.182

def test_incomplete_horizon():
    assert forward_metrics([10,11,12],0,5) is None

from tracking import update_outcomes

def test_outcome_tracker_uses_full_market_daily_snapshots(tmp_path):
    from tracking import update_outcomes
    snapshots=tmp_path/"snapshots"; snapshots.mkdir()
    dates=pd.bdate_range("2024-01-02",periods=61)
    for i,date in enumerate(dates):
        pd.DataFrame({"代码":["600000"],"最新价":[10.0+i*0.1]}).to_csv(
            snapshots/(date.strftime("%Y%m%d")+".csv"),index=False)
    archive=tmp_path/"archive.csv"
    pd.DataFrame([{"code":"600000","as_of":"2024-01-02T15:10:00+08:00"}]).to_csv(archive,index=False)
    result=update_outcomes(archive,snapshots)
    assert pd.notna(result.loc[0,"3w_return"])
    assert pd.notna(result.loc[0,"6w_return"])
    assert pd.notna(result.loc[0,"12w_return"])
    assert result.loc[0,"3w_return"] > 0
    assert pd.notna(result.loc[0,"3w_net_return"])
    assert result.loc[0,"3w_net_return"] < result.loc[0,"3w_return"]

def test_trading_calendar_blocks_non_trading_day(tmp_path, monkeypatch):
    import scanner
    from datetime import datetime, timedelta
    monkeypatch.setattr(scanner, "CACHE", tmp_path)
    today=datetime.now().date()
    pd.DataFrame({"trade_date":[(today-timedelta(days=1)).isoformat()]}).to_csv(
        tmp_path/"trade_dates.csv",index=False)
    assert scanner.is_trading_day() is False


def test_tencent_spot_normalization_estimates_turnover():
    raw=pd.DataFrame({
        "code":["sh600000"], "name":["测试银行"], "zdf":["1.5"],
        "hsl":["0.5"], "ltsz":["1000"],
    })
    result=normalize_spot(raw,"Tencent")
    assert result.loc[0,"代码"]=="600000"
    assert result.loc[0,"名称"]=="测试银行"
    assert result.loc[0,"涨跌幅"]==1.5
    assert result.loc[0,"成交额"]==500_000_000
    assert bool(result.loc[0,"成交额估算"])
    assert result.loc[0,"数据源"] == "Tencent"


def test_tencent_history_english_schema_normalization():
    from scanner import normalize_history
    raw=pd.DataFrame({
        "date":["2026-11-28","2026-12-01"],
        "open":["10.0","10.2"], "close":["10.1","10.4"],
        "high":["10.3","10.5"], "low":["9.9","10.0"],
        "volume":["100000","120000"], "amount":["1000000","1250000"],
    })
    result=normalize_history(raw,"Tencent")
    assert list(result["收盘"])==[10.1,10.4]
    assert list(result["成交量"])==[100000,120000]
    assert list(result["最高"])==[10.3,10.5]
    assert "日期" in result.columns and "成交额" in result.columns


def test_baostock_history_schema_normalization():
    from scanner import normalize_history
    raw = pd.DataFrame({
        "date": ["2026-11-30", "2026-12-01"],
        "open": ["10.0", "10.2"], "close": ["10.1", "10.4"],
        "high": ["10.3", "10.5"], "low": ["9.9", "10.0"],
        "volume": ["100000", "120000"], "amount": ["1000000", "1250000"],
        "turn": ["0.5", "0.6"], "pctChg": ["1.0", "2.9"],
    })
    result = normalize_history(raw, "BaoStock")
    assert list(result["收盘"]) == [10.1, 10.4]
    assert list(result["成交量"]) == [100000, 120000]
    assert list(result["最高"]) == [10.3, 10.5]
    assert list(result["换手率"]) == [0.5, 0.6]
    assert list(result["涨跌幅"]) == [1.0, 2.9]



def test_market_environment_reports_counts_and_attack_assessment():
    d = pd.DataFrame({"涨跌幅":[2,1,0,-1,3,10.2,-10.1],"总市值":[10,20,30,40,50,60,70],"成交额":[100]*7})
    result = summarize_market(d)
    assert result["up_count"] == 4
    assert result["down_count"] == 2
    assert result["flat_count"] == 1
    assert result["limit_up_proxy"] == 1
    assert result["limit_down_proxy"] == 1
    assert result["attack_assessment"] in ("进攻条件较好","控制仓位、精选方向","防守优先")
    assert "data_gaps" in result


def test_research_brief_has_separate_evidence_dimensions():
    import numpy as np
    from scanner import evaluate
    close = np.linspace(10, 16, 160)
    # Deterministic OHLCV series with a mild uptrend and bounded daily ranges.
    frame = pd.DataFrame({
        "收盘": close,
        "最高": close * 1.015,
        "最低": close * 0.985,
        "成交量": np.linspace(1000, 1400, 160),
        "日期": pd.bdate_range("2026-01-01", periods=160)
    })
    result = evaluate(frame)
    assert result is not None
    assert sum(result[k] for k in ("trend_score","momentum_score","volume_score","risk_score","location_score")) == result["score"]
    assert "research_thesis" in result and result["research_thesis"]
    assert 0 < result["invalidation_price"] < result["current_price"]
    assert result["pullback_zone_low"] < result["pullback_zone_high"]
    assert result["pullback_zone_label"] in ("回撤承接观察区", "均线修复观察区")
    assert result["sector_evidence"].startswith("待补证")
    assert result["fund_flow_evidence"].startswith("待补证")
    assert result["catalyst_evidence"].startswith("待补证")
    assert result["fundamental_evidence"].startswith("待补证")



def test_index_code_normalization_handles_provider_variants():
    assert normalize_index_code("sh.000001") == "sh000001"
    assert normalize_index_code("000001") == "sh000001"
    assert normalize_index_code("399001") == "sz399001"
    assert normalize_index_code("sz399006") == "sz399006"



def test_index_snapshot_uses_renamed_sina_daily_endpoint(monkeypatch):
    import sys
    from types import SimpleNamespace
    class FakeAk:
        @staticmethod
        def index_zh_spot_sina():
            return pd.DataFrame({
                "代码": ["sh000001", "sz399001", "sz399006"],
                "名称": ["上证指数", "深证成指", "创业板指"],
                "最新价": [3650, 11000, 2470],
                "涨跌幅": [-0.5, -1.0, -2.0],
            })
        @staticmethod
        def index_zh_daily_sina(symbol):
            return pd.DataFrame({"close": list(range(100, 130))})
    monkeypatch.setitem(sys.modules, "akshare", FakeAk)
    result = index_snapshot()
    assert result["status"] == "ok"
    assert len(result["indices"]) == 3
    assert result["indices"][0]["return_5d"] is not None
    assert result["indices"][0]["return_20d"] is not None



def test_industry_snapshot_accepts_sina_board_name_column(monkeypatch):
    import sys
    class FakeAk:
        @staticmethod
        def stock_sector_spot():
            return pd.DataFrame({"板块": ["半导体", "电力设备"], "涨跌幅": ["2.5", "-1.2"]})
    monkeypatch.setitem(sys.modules, "akshare", FakeAk)
    result = industry_snapshot()
    assert result["status"] == "ok"
    assert result["leaders"][0]["industry"] == "半导体"
    assert result["laggards"][0]["industry"] == "电力设备"



def test_intraday_tencent_quote_fallback_marks_estimated_turnover(monkeypatch):
    import sys
    from intraday_scanner import fetch_spot
    class FakeAk:
        @staticmethod
        def stock_zh_a_spot_tx():
            return pd.DataFrame({
                "code": ["sh600000"], "name": ["测试银行"], "zdf": ["1.5"],
                "hsl": ["0.5"], "ltsz": ["1000"], "trade": ["10.25"],
            })
    monkeypatch.setitem(sys.modules, "akshare", FakeAk)
    result = fetch_spot()
    assert result.loc[0, "代码"] == "600000"
    assert result.loc[0, "最新价"] == 10.25
    assert result.loc[0, "成交额"] == 500_000_000
    assert result.attrs["source"] == "Tencent"
    assert result.attrs["amount_estimated"] is True
