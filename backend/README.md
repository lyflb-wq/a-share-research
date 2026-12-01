# 本地分析后端

本项目采用轻量前后端分离结构。FastAPI 是本地数据与分析服务；现有 HTML 是展示前端。

## 启动（Mac mini）

```bash
cd a-share-research
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
export ASHARE_DATA_DIR="$HOME/ashare-data"
uvicorn src.backend:app --host 127.0.0.1 --port 8765
```

浏览器打开 http://127.0.0.1:8765 。接口文档：http://127.0.0.1:8765/docs 。

默认只监听本机回环地址，不暴露到公网。若需要局域网或公网访问，应先配置访问认证、HTTPS 和防火墙，不要直接把服务绑定到 0.0.0.0。

## API

- GET /api/health：服务状态
- GET /api/market/latest：最新市场与选股研究结果
- GET /api/stocks?min_score=60&limit=500：候选股票
- GET /api/database/status：本地 DuckDB 覆盖率与日期范围
- POST /api/scan：后台启动一次完整扫描（可设置 ASHARE_BACKEND_TOKEN）
- GET /api/scan/status：扫描状态和数据库状态

扫描进程使用当前 Python 环境，数据目录由 ASHARE_DATA_DIR 指定。运行日志写入 reports/backend_scan.log。

## 设计边界

当前后端第一阶段提供本地 API、数据库状态、候选结果服务和后台扫描入口。它不会伪装尚未接入的资金流、基本面或新闻研究能力。后续再拆分采集任务、因子计算、事件研究、回测和任务调度服务。
