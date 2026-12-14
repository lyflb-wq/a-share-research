# 贝叶斯证据更新层

## 作用

src/bayesian_evidence.py 为一个明确的投资假设维护可审计的证据账本。它将先验概率与支持/反对证据的似然比相乘，输出后验概率。该模块不连接现有选股评分、不改变推荐状态，也不生成买卖指令。

## 输入约定

每条证据必须提供：

- evidence_id：全局唯一的证据编号；重复编号会被拒绝。
- hypothesis_id：该证据所检验的投资假设。
- observed_at：ISO-8601 日期或时间。
- family：证据类别，例如订单、价格、政策、资本行为、财务、竞争格局。
- independence_group：独立性分组。同一事件、同一原始数据或转载链使用同一分组。
- kind：fact、inference 或 hypothesis。
- direction：supports、opposes 或 neutral。
- likelihood_ratio：由研究员明确输入，范围 1–100。支持证据使用 LR，反对证据使用其倒数；中性证据必须为 1。
- statement 和 source：可追溯的简述与来源。

重要：LR 不是“证据强度分数”，而是该证据在假设成立与不成立两种情况下出现概率的比值。第一版不自动估计 LR，也不提供未经校准的默认值。不要把媒体报道条数、主观语气或模型置信度直接当作 LR。

## 更新规则

贝叶斯公式：posterior odds = prior odds × likelihood ratios。

- fact 和 inference 可参与更新；hypothesis 只保留在审计记录中，不参与后验计算。
- 同一个 independence_group 只计入绝对对数似然比最大的那条证据，避免同一事件被多家媒体转载后重复计权。
- 同一组中如果同时出现支持和反对材料，当前实现仍选择绝对 LR 最大的一条；研究员应谨慎设置分组，不能把真正独立的反证错误合并。
- 每次新增证据返回一个新的不可变账本；证据 ID 不允许覆盖。
- append_snapshot 以 JSONL 方式追加完整快照，不改写旧记录。

## 使用示例

```python
from src.bayesian_evidence import Evidence, EvidenceLedger, append_snapshot

ledger = EvidenceLedger(
    hypothesis_id="H-2026-001",
    prior_probability=0.50,  # 研究员给出的先验，不由程序猜测
)

item = Evidence(
    evidence_id="E-0001",
    hypothesis_id="H-2026-001",
    observed_at="2026-12-14T10:00:00+08:00",
    family="industry_orders",
    independence_group="customer_A_contract_announcement",
    kind="fact",
    direction="supports",
    likelihood_ratio=2.0,  # 必须有明确研究依据
    statement="核心客户披露新增长期采购合同",
    source="公告 URL 或本地证据文件编号",
)

ledger = ledger.add(item)
result = ledger.calculate()
print(result["posterior_probability"])
append_snapshot("reports/evidence/H-2026-001.jsonl", ledger)
```

## 当前限制与验收

1. 先验概率和 LR 均由研究员明确给出，尚未用历史样本校准。
2. 证据独立性分组需要研究员维护；错误分组会导致信息被重复计权或被过度合并。
3. 当前后验概率仅表达“给定当前输入和假设”的更新结果，不等于股票上涨概率、收益率或推荐概率。
4. 在接入真实研究链前，应先对同一假设做双人/双轮标注一致性检查，并保存原始来源。
5. 只有积累足够的历史假设与结果标签后，才考虑估计分层 LR 或做概率校准。

## 本阶段边界

贝叶斯层目前是可单测的独立模块。尚未接入 Dashboard、自动研究流水线或正式推荐状态；在 HMM/GARCH 本地真实数据验证之前，不把它们串成自动交易决策链。
