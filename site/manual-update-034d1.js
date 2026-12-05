/* DEV_TASK_034-D1/R1: dashboard manual update control.
   All progress comes from the backend ledger or the detached worker's
   loopback progress endpoint. No timers invent percentages or success states.
   Stop is cooperative: a request is persisted, then observed by the collector
   only after the current stock has reached a safe write boundary. */
(() => {
  const API_BASE = window.ASHARE_API_BASE || '';
  const $ = (id) => document.getElementById(id);
  const btn = $('manualUpdateBtn');
  if (!btn) return;
  const stopBtn = $('manualStopBtn');
  const LS_KEY = 'dev034d1_manual_run_id';
  const TERMINAL = new Set(['success', 'partial', 'failed', 'interrupted', 'cancelled']);
  const FALLBACK_PORTS = [8767, 8768, 8769, 8770];
  let timer = null;
  let finalTimer = null;
  let activeRunId = localStorage.getItem(LS_KEY) || '';
  let lastState = null;

  const label = (s) => {
    if (!s) return '等待启动';
    if (s.status === 'success') return '全部成功';
    if (s.status === 'partial') return '部分成功';
    if (s.status === 'failed') return '执行失败';
    if (s.status === 'interrupted') return '异常中断';
    if (s.status === 'cancelled') return '已停止（部分采集结果已保留）';
    if (s.status === 'stopping') return '正在停止';
    if (s.status === 'running' && s.current_stage === 'collection') return '正在采集';
    if (s.status === 'running' && s.current_stage === 'research_pipeline') return '正在分析';
    if (s.status === 'running') return '正在执行';
    return String(s.status);
  };
  const stageLabel = (s) => ({
    success: '完成', failed: '失败', partial: '部分成功', skipped: '已停止',
    cancelled: '已停止', running: '执行中'
  }[s] || s || '—');
  const fmt = (v) => (v == null || v === '' ? '—' : String(v));
  const numOr = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const pctText = (v) => {
    const n = numOr(v);
    return n == null ? '—' : (n <= 1 ? (n * 100).toFixed(1) : Number(n).toFixed(1)) + '%';
  };
  const setText = (id, value) => { const el = $(id); if (el) el.textContent = value; };
  const show = (id, visible) => { const el = $(id); if (el) el.style.display = visible ? '' : 'none'; };

  function renderCumulative(s) {
    const total = numOr(s.universe_total);
    const attempted = numOr(s.attempted_count);
    const available = total != null && total > 0 && attempted != null;
    if (!available) {
      setText('muUniverseProgress', '暂不可用（当前状态快照无累计字段）');
      setText('muBatchProgress', '暂不可用');
      setText('muStockCounts', '暂不可用');
      setText('muCoverageRatio', '暂不可用');
      setText('muTargetDate', '暂不可用');
      setText('muCoveragePct', '暂不可用');
      setText('muUpdatedAt', fmt(s.updated_at));
      setText('muUnfinished', '暂不可用');
      return false;
    }
    const success = numOr(s.success_count) ?? 0;
    const failed = numOr(s.failed_count) ?? 0;
    const skipped = numOr(s.skipped_count) ?? 0;
    const pending = numOr(s.pending_count) ?? Math.max(0, total - attempted - skipped);
    const ratio = numOr(s.coverage_ratio);
    const live = s.live_progress && s.live_progress.attempted != null
      ? ' · 逐股实时 ' + s.live_progress.attempted + '/' + total : '';
    setText('muUniverseProgress', attempted + ' / ' + total + ' 只 · ' +
      (ratio != null ? '成功率 ' + (ratio * 100).toFixed(1) + '%' : '成功率 —') + live);
    setText('muBatchProgress', '第 ' + fmt(s.current_batch) + ' 批 / 预计 ' +
      fmt(s.total_batches) + ' 批 · 本批 ' + fmt(s.current_batch_size) + ' 只');
    setText('muStockCounts', '成功 ' + success + ' · 失败 ' + failed +
      ' · 跳过 ' + skipped + ' · 待处理 ' + pending);
    setText('muCoverageRatio', (ratio != null ? '成功率 ' + (ratio * 100).toFixed(1) + '%' : '成功率 —')
      + ' · 数据截止 ' + fmt(s.data_cutoff));
    setText('muTargetDate', fmt(s.target_trade_date || s.data_cutoff));
    setText('muCoveragePct', '行情 ' + pctText(s.daily_bars_coverage) +
      ' · 估值 ' + pctText(s.valuation_coverage));
    setText('muUpdatedAt', fmt(s.updated_at));
    const items = Array.isArray(s.unfinished_codes) ? s.unfinished_codes : [];
    if (!items.length) {
      setText('muUnfinished', TERMINAL.has(s.status) ? '全部目标均有处理结果' : '—');
    } else {
      const lines = items.slice(0, 200).map(x =>
        (x.code || '?') + ' · ' + (x.category || '未处理') + ' · ' + (x.reason || '无原因'));
      if (items.length > 200) lines.push('……另有 ' + (items.length - 200) + ' 只，详见运行台账');
      setText('muUnfinished', lines.join('\n'));
    }
    return true;
  }

  function renderStop(s) {
    const stopping = s.status === 'stopping';
    const cancelled = s.status === 'cancelled';
    const visible = stopping || cancelled || Boolean(s.stop_requested);
    show('muStopRow', visible);
    if (!visible) {
      setText('muStopMessage', '—');
      return;
    }
    const parts = [];
    if (cancelled) parts.push('已停止（部分采集结果已保留），本次未启动研究流水线');
    else if (stopping) parts.push('正在停止：等待当前股票安全结束');
    else parts.push('停止请求已提交');
    if (s.stop_reason) parts.push('原因：' + s.stop_reason);
    if (s.stopped_at) parts.push('停止时间：' + s.stopped_at);
    setText('muStopMessage', parts.join(' · '));
  }

  function render(s) {
    if (!s) return;
    lastState = s;
    $('muStatus').textContent = label(s);
    $('muLastRun').textContent = fmt(s.started_at);
    $('muRunId').textContent = fmt(s.run_id);
    $('muCutoff').textContent = fmt(s.data_cutoff);
    $('muCollectionRun').textContent = fmt(s.collection_run_id);
    $('muStage').textContent = '当前阶段：' + fmt(s.current_task || s.current_stage);
    const cumulative = renderCumulative(s);
    renderStop(s);
    const total = numOr(s.universe_total);
    const attempted = numOr(s.attempted_count);
    const pct = cumulative ? (100 * attempted / total) : Number(s.progress_percent);
    const hasPct = Number.isFinite(pct) && pct > 0;
    $('muProgressFill').style.width = hasPct ? Math.min(100, Math.max(0, pct)) + '%' : '0%';
    $('muProgressText').textContent = hasPct
      ? ((cumulative ? '累计股票进度：' + attempted + '/' + total + ' · ' : '真实阶段进度：')
        + pct.toFixed(1) + '% · ' + (s.completed_stages || 0) + '/' + (s.total_stages || 0) + ' 阶段')
      : (s.status === 'running' ? '正在执行 / 进度暂不可用' : '等待启动 · 进度暂不可用');

    const cov = s.collection && s.collection.coverage;
    $('muCollectionCounts').textContent = cov
      ? fmt(cov.bars) + ' / ' + fmt(cov.valuations)
      : '—';
    $('muCoverage').textContent = cov
      ? '覆盖 ' + fmt(cov.valuations) + '/' + fmt(cov.expected) + ' · 阈值 ' + fmt(cov.threshold)
      : '—';

    const summary = (s.stage_details || []).find(x => x.name === 'result_summary');
    const res = (summary && summary.result) || {};
    const tasks = res.task_statuses || {};
    const newOpp = res.new_opportunities;
    const newSubj = res.research_subjects;
    $('muResearchCounts').textContent = (newOpp != null || newSubj != null)
      ? (fmt(newOpp) + ' / ' + fmt(newSubj)) : '—';
    $('muPipelineStatus').textContent = s.pipeline_run_id
      ? fmt(s.pipeline_run_id) + ' · ' + (s.research && s.research.status ? s.research.status : fmt(s.status))
      : '—';

    const stages = s.stage_details || [];
    $('muStages').innerHTML = stages.length ? stages.map(x =>
      '<div class="mu-stage" data-status="' + (x.status || '') + '"><b>' + (x.label || x.name) +
      '</b><span>' + (x.message || '') + '</span><em>' + stageLabel(x.status) + '</em></div>'
    ).join('') : '<div class="empty">暂无阶段明细</div>';

    const failedTasks = Object.entries(tasks).filter(([, v]) => v === 'failed' || v === 'skipped');
    const parts = [];
    if (s.error) parts.push(s.error);
    if (failedTasks.length) parts.push('子任务：' + failedTasks.map(([k, v]) => k + '=' + stageLabel(v)).join('，'));
    if (s.status === 'partial' && !parts.length) parts.push('部分子任务未完全完成，详见阶段明细');
    $('muError').textContent = parts.join(' | ');

    const running = !TERMINAL.has(s.status);
    btn.disabled = running || s.status === 'stopping';
    const canStop = s.status === 'running' && s.current_stage === 'collection';
    if (stopBtn) {
      stopBtn.disabled = !canStop;
      stopBtn.textContent = s.status === 'stopping' ? '请求已提交' : '停止采集';
    }
    $('muHint').textContent = s.status === 'stopping'
      ? '停止请求已提交；等待 worker 在当前股票写完后安全退出'
      : s.status === 'cancelled'
        ? '已停止；确认运行锁释放后可重新启动下一次更新'
        : running
          ? '运行中，已禁用重复启动；采集阶段可停止，刷新页面会恢复进度'
          : '同一时间只允许一个采集或研究任务';
    if (running) schedule();
    else {
      if (timer) { clearInterval(timer); timer = null; }
      if (!finalTimer) {
        finalTimer = setTimeout(() => { finalTimer = null; if (activeRunId) fetchState(activeRunId).then(render); }, 15000);
      }
    }
  }

  async function fetchState(runId) {
    try {
      const r = await fetch(API_BASE + '/api/research-pipeline/manual-update/' + runId, { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (_) { /* backend may be stopped by the collection wrapper */ }
    if (API_BASE) return null;
    for (const port of FALLBACK_PORTS) {
      try {
        const r = await fetch('http://127.0.0.1:' + port + '/api/manual-update/progress/' + runId, { cache: 'no-store' });
        if (r.ok) return await r.json();
      } catch (_) { /* try next loopback progress port */ }
    }
    return null;
  }

  async function postStop(runId) {
    try {
      const r = await fetch(API_BASE + '/api/research-pipeline/manual-update/' + runId + '/stop', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
      });
      if (r.ok || r.status === 409) return await r.json();
    } catch (_) { /* backend is down during collection */ }
    if (API_BASE) return null;
    for (const port of FALLBACK_PORTS) {
      try {
        const r = await fetch('http://127.0.0.1:' + port + '/api/manual-update/stop/' + runId, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Manual-Stop': '1' },
          body: JSON.stringify({ reason: '用户在 Dashboard 点击停止采集' })
        });
        if (r.ok || r.status === 409) return await r.json();
      } catch (_) { /* try next loopback progress port */ }
    }
    return null;
  }

  function schedule() {
    if (timer) return;
    timer = setInterval(async () => {
      if (!activeRunId) return;
      const s = await fetchState(activeRunId);
      if (s) render(s);
      else {
        $('muStatus').textContent = '正在执行';
        $('muProgressText').textContent = '进度暂不可用（采集期间后端可能短暂停止）';
        setText('muUniverseProgress', '进度暂不可用');
        setText('muBatchProgress', '进度暂不可用');
        setText('muStockCounts', '进度暂不可用');
        setText('muCoverageRatio', '进度暂不可用');
        setText('muTargetDate', '进度暂不可用');
        setText('muCoveragePct', '进度暂不可用');
      }
    }, 3000);
  }

  btn.addEventListener('click', async () => {
    if (API_BASE) {
      $('muStatus').textContent = '需本地后端';
      $('muHint').textContent = '手动更新请通过 http://127.0.0.1:8765/ 操作，GitHub Pages 不提供写入入口';
      btn.disabled = false;
      return;
    }
    btn.disabled = true;
    if (stopBtn) stopBtn.disabled = true;
    $('muStatus').textContent = '正在受理…';
    $('muHint').textContent = '正在检查并发冲突';
    try {
      const r = await fetch(API_BASE + '/api/research-pipeline/manual-update', { method: 'POST' });
      const d = await r.json();
      if (d.accepted) {
        activeRunId = d.run_id;
        localStorage.setItem(LS_KEY, activeRunId);
        $('muHint').textContent = '已受理：' + activeRunId;
        schedule();
        const s = await fetchState(activeRunId);
        if (s) render(s);
      } else {
        $('muStatus').textContent = d.status ? label(d) : '启动被拒绝';
        $('muError').textContent = d.message || '已有任务运行，未重复启动';
        $('muRunId').textContent = fmt(d.run_id);
        $('muHint').textContent = '未启动第二个任务';
        btn.disabled = false;
      }
    } catch (e) {
      $('muStatus').textContent = '启动失败';
      $('muError').textContent = String(e);
      $('muHint').textContent = '请确认通过 http://127.0.0.1:8765/ 打开本页面';
      btn.disabled = false;
    }
  });

  if (stopBtn) {
    stopBtn.addEventListener('click', async () => {
      if (!activeRunId) {
        $('muError').textContent = '没有可停止的运行';
        return;
      }
      stopBtn.disabled = true;
      stopBtn.textContent = '请求已提交';
      $('muStatus').textContent = '正在停止';
      $('muHint').textContent = '正在提交停止请求（等待当前股票安全结束）';
      const d = await postStop(activeRunId);
      if (d && d.accepted) {
        $('muStatus').textContent = '正在停止';
        $('muHint').textContent = d.message || '已提交停止请求';
        const s = await fetchState(activeRunId);
        if (s) render(s);
        else schedule();
      } else {
        $('muStatus').textContent = lastState ? label(lastState) : '停止请求未提交';
        $('muError').textContent = d && d.message ? d.message : '停止请求未送达；本机进度服务可能不可用';
        $('muHint').textContent = '请刷新页面后重试';
      }
    });
  }

  (async () => {
    if (activeRunId) {
      const s = await fetchState(activeRunId);
      if (s) { render(s); return; }
      localStorage.removeItem(LS_KEY);
      activeRunId = '';
    }
    try {
      const r = await fetch(API_BASE + '/api/research-pipeline/manual-update', { cache: 'no-store' });
      if (r.ok) {
        const d = await r.json();
        if (d.run) {
          activeRunId = d.run.run_id;
          localStorage.setItem(LS_KEY, activeRunId);
          render(d.run);
        }
      }
    } catch (_) { /* offline: keep waiting state */ }
  })();
})();
