# 历史行情数据库（免费方案）

## 当前方案
- 数据源：BaoStock 免费日线接口。
- 覆盖范围：沪深主板 + 创业板，证券代码以数据源证券列表为准。
- 初始回溯：2023-12-01 起，逐批补齐；每日增量时向前重叠 10 天，覆盖节假日与临时缺数。
- 数据库：DuckDB，文件位于 `data/history_db/ashare.duckdb`。
- 行情表 `daily_bars`：开高低收、成交量、成交额、换手率、涨跌幅、证券代码、交易日、数据源与更新时间。
- 估值表 `valuation_daily`：PE-TTM、PB-MRQ、PS-TTM、PCF-TTM、换手率、交易状态、ST 标记；参考竞品 `stock-data-share` 的 BaoStock 估值接口方式独立采集，失败不影响行情表。
- 每10只股票写入一次检查点和状态文件，默认每轮处理500只；可通过工作流手动输入调整批次。
- 扫描程序已读取每只股票最新一条估值快照，并将 PE-TTM、PB-MRQ、PS-TTM、PCF-TTM 与估值日期写入候选结果；网页候选卡同步显示这些字段及估值覆盖数。
- 估值字段目前只展示、不参与研究评分或候选排序。待真实数据覆盖率、异常值和时点口径验证后，再考虑加入估值因子，避免把缺失值或负利润 PE 错当成便宜。
- 调度：GitHub Actions 工作流，每个交易日自动更新；首次补库可手动运行；默认每轮500只；按接口稳定性逐步增大或缩小批次。
- 费用：不使用付费 API、云主机、R2、数据库托管或 Git LFS。

## 数据保存与限制
数据库主工作副本通过 GitHub Actions Cache 免费保存，不提交到 Git 仓库，也不进入 GitHub Pages。每次历史库任务结束后，另行上传 DuckDB、状态文件和 SHA-256 校验文件为 GitHub Actions Artifact，供 Mac mini 下载初始化；Artifact 暂定保留14天，必须及时下载。Actions Cache 仍可能被清理或驱逐，不能视为永久备份。
GitHub Actions 免费额度与缓存空间受账户/仓库政策限制，若达到平台限制，工作流会失败并在运行日志中报告；不会自动转用付费服务。

## 重要研究限制
1. BaoStock 是免费公共数据源，无服务等级保证；接口中断时该批次会记录失败，不会伪造数据。
2. 当前证券列表与历史退市证券覆盖取决于源端；回测前必须检查幸存者偏差。
3. 行情表保存前复权日线，适合常规技术分析；估值表单独保存不复权口径的每日估值快照。严格历史回测仍需验证估值字段的历史可得性，并处理复权因子、停复牌、涨跌停制度变化、财报披露时点和历史成分股。
4. 本库是日线研究底座，不代表已经具备全市场分钟级数据、完整财务指标或点时财务数据库。
5. 不做自动交易。
6. 推荐信号的3/6/12周前瞻表现同时记录毛收益与扣除20bp双边成本假设后的净收益；该成本是统一回测估算，不等于用户实际券商费率，后续应按账户佣金、最低收费、印花税及滑点调整。页面绩效胜率与平均收益优先使用净收益口径。

## 本地迁移（例如 Mac mini）
数据库目录通过 `ASHARE_DATA_DIR` 环境变量配置；不设置时默认使用仓库内的 `data/`。本地安装依赖后，可将数据库文件放到任意本地数据目录并设置环境变量：

```bash
export ASHARE_DATA_DIR="$HOME/ashare-data"
python src/history_database.py --max-symbols 500
```

数据库文件将位于 `$ASHARE_DATA_DIR/history_db/ashare.duckdb`。代码与数据分离，迁移时复制整个 `history_db` 目录即可；GitHub Actions 的历史库工作流完成后，在该次运行页面的 Artifacts 区域下载 `ashare-duckdb-bootstrap`，解压后将 `ashare.duckdb` 放入 `$HOME/ashare-data/history_db/`，同时保留 `status.json`。SHA-256 文件可用于校验。每日扫描工作流还会提供 `ashare-full-market-snapshot`，其中包含全市场 `spot.csv`、交易日历和 `latest.json`。两个 Artifact 均保留14天，需及时下载。

## 查看数据库
在工作流日志中查找 `DATABASE_STATUS`，其中包含累计记录数、证券覆盖数、起止日期和本次失败数量。后续可在分析任务中通过 DuckDB 查询数据库表。
