import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from ai_research import build_pack, write_pack, render_markdown

def fixture():
    return {"status":"ok","updated_at":"2026-12-01T07:00:00+00:00",
        "market":{"regime":"偏弱","market_score":24,"up_count":10,"down_count":20},
        "coverage":{"analyzed":12,"eligible_after_filters":100,"partial":True},
        "industries":{"leaders":[{"industry":"半导体","change_pct":1.2}],"laggards":[]},
        "indices":{"status":"ok","indices":[]},
        "candidates":[
            {"code":"600001","name":"甲","state":"突破临界观察","score":80,"current_price":10.0,"fundamental_evidence":"待补证"},
            {"code":"600002","name":"乙","state":"短线过热","score":99},
            {"code":"600003","name":"丙","state":"趋势回撤观察","score":59},
            {"code":"600004","name":"丁","state":"趋势修复观察","score":70}]}

def test_build_pack_filters_watch_candidates_and_preserves_unknowns():
    pack=build_pack(fixture())
    assert [x["code"] for x in pack["candidates"]]==["600001","600004"]
    assert pack["candidates"][0]["fundamental_evidence"]=="待补证"
    assert pack["data_integrity"]["field_level_source_urls_available"] is False
    assert pack["data_integrity"]["unknown_values_must_remain_null"] is True
    assert len(pack["evidence_fingerprint"])==64
    assert build_pack(fixture())["evidence_fingerprint"] == pack["evidence_fingerprint"]

def test_pack_rejects_non_ok_scan():
    data=fixture(); data["status"]="error"
    try: build_pack(data)
    except ValueError: return
    raise AssertionError("non-ok scan must not produce an AI pack")

def test_markdown_discloses_source_gaps_and_no_trade_instruction():
    md=render_markdown(build_pack(fixture()))
    assert "缺少逐字段原始来源链接" in md
    assert "不得修改量化评分" in md
    assert "甲（600001）" in md

def test_write_pack_outputs_json_and_markdown(tmp_path):
    source=tmp_path/"latest.json"
    source.write_text(json.dumps(fixture(),ensure_ascii=False),encoding="utf-8")
    out_json=tmp_path/"site/data/ai_research_pack.json"; out_md=tmp_path/"reports/ai_research_pack.md"
    pack=write_pack(source,out_json,out_md)
    assert out_json.exists() and out_md.exists()
    assert json.loads(out_json.read_text(encoding="utf-8"))["evidence_fingerprint"]==pack["evidence_fingerprint"]
