import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"src"))
import pandas as pd
from scanner import evaluate, mainboard
from market import summarize_market

def test_mainboard_filter():
    assert mainboard("600000") and mainboard("002001")
    assert not mainboard("300001") and not mainboard("688001") and not mainboard("430001")

def test_market_breadth():
    d=pd.DataFrame({"涨跌幅":[2,-1,0,5,-4,1]})
    s=summarize_market(d)
    assert s["up_ratio"]==0.5 and s["regime"] in ("偏强","偏弱","中性/分化")

def test_evaluate_insufficient():
    assert evaluate(pd.DataFrame({"close":[1,2],"volume":[1,2]})) is None
