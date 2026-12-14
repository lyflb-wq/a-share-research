# 同花顺智能选股工作台

## 目标

在现有主板研究系统旁增加一个独立选股工作台，使用同花顺公开 REST API 的行情、估值、财务指标和特色交易数据，配合现有本地 DuckDB 日线，形成可追溯的候选股票截面。此模块不修改原有扫描器、模拟盘或研究流水线。

## 数据边界

| 数据 | 接口/来源 | 用途 |
|---|---|---|
| 全市场行情快照 | `/api/a-share/prices/snapshot` | 市场宽度、成交额、价格 |
| 行业指数目录与行情 | `/api/a-share-index/catalog/ths-index-list`、`/api/a-share-index/prices/snapshot` | 行业强弱排序 |
| 主板估值 | `/api/a-share/valuations/snapshot` | PE/PB/PS/PCF 横截面 |
| 财务指标 | `/api/a-share/financials/indicators` | 成长、盈利、偿债、营运、现金流 |
| 龙虎榜 | `/api/a-share/special-data/dragon-tiger-list` | 公开机构/游资参与记录 |
| 热股榜/飙升榜 | `/api/a-share/special-data/hot-stock-list`、`skyrocket-list` | 市场关注度 |
| 异动/涨停池 | `abnormal-monitor-list`、`limit-up-pool` | 交易事件观察 |
| 历史日线 | 本地 DuckDB `daily_bars` | 20/60日趋势和均线 |

**不接入或不推断：** 主力资金流向、分钟级高频动向、筹码形态属于同花顺 AI 客户端端内专用能力，不是公开 API 可调用能力。龙虎榜仅代表公开披露的上榜交易，不等同于完整机构持仓或“庄家行为”。

## 运行

Python 3.10+，复用当前项目依赖与本地 DuckDB。

```bash
export HITHINK_FINANCE_API_KEY="在同花顺管理页申请的 API Key"
export ASHARE_DATA_DIR="$HOME/ashare-data"  # 可选；默认读取该目录
python src/hithink_screener.py
```

可选参数：

```bash
python src/hithink_screener.py --financial-limit 80 --min-turnover 20000000
python src/hithink_screener.py --report 2026-3
python src/hithink_screener.py --output /tmp/hithink_screener.json
```

生成文件：`site/data/hithink_screener.json`。API Key 只从环境变量读取，不写入文件、日志或前端。数据快照保存在本地，不应将供应商原始数据自动提交到公开 GitHub 仓库；是否允许公开展示/再分发以账号授权和服务条款为准。

## 打开 Dashboard

本地 FastAPI 已启动时：

- `http://127.0.0.1:8765/assets/hithink-screener.html`

GitHub Pages 部署时页面路径为：

- `https://lyflb-wq.github.io/a-share-research/hithink-screener.html`

GitHub Pages 只有在数据 JSON 被单独发布后才会显示数据；默认流程只建议本地生成和查看，避免把授权数据误发布到公开站点。

## 评分解释

- 价格趋势 30%
- 财务质量 30%
- 相对估值 20%
- 公开市场参与 20%

每个维度内部使用可解释的启发式规则。缺失维度不补零、不计入分母，覆盖率随之下降。财务指标只对初筛后的前 N 只股票逐只查询，默认 N=80；其余股票的财务维度为空，不能把缺失理解为财务差。估值分位在当次主板候选集合内计算，不是行业中性估值。最终分数不是预测概率，也不是买卖建议。

## 重要限制 / 下一阶段

1. 第一次接入先核对 API Key 权限、接口频率、报告期和字段单位。
2. 当前财务指标是单股接口，默认只覆盖前 80 只初筛股票；后续可增加分层队列和缓存。
3. 本地日线来自已有 DuckDB，需确认其复权口径、更新时间和股票覆盖范围。技术指标日期在个股详情中展示。
4. 当前只做研究候选排序，不执行交易、不自动生成正式推荐。
5. 行业轮动与成分股映射、公告事件、历史点时财务回测、因子有效性检验将在验证基础上迭代。
