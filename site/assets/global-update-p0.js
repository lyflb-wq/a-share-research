/* Dashboard1 P0: global manual update entry + cross-page progress overlay.
 * Shared orchestrator (/api/update/*) with automatic updates. All progress is
 * read from the backend state machine; no fake timers or invented percentages.
 */
(function () {
  'use strict';
  var API_BASE = window.ASHARE_API_BASE || '';
  var POLL_MS = 2500;

  function $(id) { return document.getElementById(id); }

  // Build the overlay once and keep it in the DOM so it survives page/tab switches.
  function ensureOverlay() {
    var box = $('p0UpdateOverlay');
    if (box) return box;
    box = document.createElement('div');
    box.id = 'p0UpdateOverlay';
    box.setAttribute('style', [
      'display:none', 'position:fixed', 'right:18px', 'bottom:18px', 'z-index:9999',
      'width:min(420px,calc(100vw - 36px))', 'max-height:60vh', 'overflow:auto',
      'background:#0f1c2d', 'border:1px solid #365577', 'border-radius:12px',
      'box-shadow:0 12px 40px rgba(0,0,0,.45)', 'padding:14px', 'font-size:13px'
    ].join(';'));
    box.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
        '<b id="p0Title">数据更新</b>' +
        '<button id="p0Close" style="padding:3px 9px;font-size:12px">收起</button>' +
      '</div>' +
      '<div id="p0Status" class="k" style="margin-top:8px">—</div>' +
      '<div id="p0Bar" style="height:6px;background:#1c3450;border-radius:4px;margin:8px 0;overflow:hidden">' +
        '<div id="p0Fill" style="height:100%;width:0;background:#3b82f6"></div>' +
      '</div>' +
      '<div id="p0Cutoff" class="k">—</div>' +
      '<div id="p0Stages" style="margin-top:8px"></div>' +
      '<div id="p0Error" style="margin-top:8px;color:#fca5a5;font-size:12px"></div>' +
      '<div style="margin-top:10px;display:flex;gap:8px">' +
        '<button id="p0Stop" disabled style="border:1px solid #7f3b3b;background:#3a1d1d;color:#ffd7d7">停止更新</button>' +
      '</div>';
    document.body.appendChild(box);
    $('p0Close').addEventListener('click', function () { box.style.display = 'none'; });
    $('p0Stop').addEventListener('click', stopUpdate);
    return box;
  }

  var STATUS_LABEL = {
    queued: '等待启动', running: '更新中', stopping: '正在停止',
    success: '更新成功', failed: '更新失败', cancelled: '已停止', skipped: '已跳过'
  };
  var STAGE_LABEL = {
    prepare_staging: '准备隔离副本', collection: '行情与估值采集',
    research: '研究与机会发现', validation: '完整性校验',
    publish: '发布新版本', mirror: '只读镜像'
  };

  function fmtTime(iso) {
    if (!iso) return '—';
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
      }).format(new Date(iso));
    } catch (_) { return iso; }
  }

  var activeRunId = null;
  var timer = null;
  var lastStatus = null;

  function render(s) {
    if (!s || !s.run_id) return;
    activeRunId = s.run_id;
    var box = ensureOverlay();
    box.style.display = 'block';
    var status = s.status || 'unknown';
    var label = STATUS_LABEL[status] || status;
    $('p0Title').textContent = '数据更新 · ' + (s.trigger === 'schedule' ? '自动' : '手动');
    $('p0Status').textContent = label + ' · 当前：' + (s.current_task || '—') + ' · 开始 ' + fmtTime(s.started_at);
    var pct = Number(s.progress_percent);
    if (!isFinite(pct)) pct = 0;
    $('p0Fill').style.width = Math.max(0, Math.min(100, pct)) + '%';
    $('p0Fill').style.background = status === 'failed' ? '#b91c1c' : (status === 'success' ? '#16a34a' : '#3b82f6');
    var cutoff = s.data_cutoff || s.previous_cutoff || '—';
    $('p0Cutoff').textContent = '数据截止日：' + cutoff +
      (s.published_version ? ' · 版本 ' + s.published_version : '');

    var stages = s.stage_details || [];
    $('p0Stages').innerHTML = stages.map(function (d) {
      var mark = d.status === 'success' ? '✓' : (d.status === 'failed' ? '✗' : (d.status === 'skipped' ? '–' : '·'));
      return '<div style="padding:2px 0;color:' +
        (d.status === 'failed' ? '#fca5a5' : '#c8d6e8') + '">' + mark + ' ' +
        (STAGE_LABEL[d.name] || d.label || d.name) +
        (d.message ? '：' + d.message : '') + '</div>';
    }).join('') || '<div class="k">暂无阶段明细</div>';

    var err = s.error || '';
    if (s.mirror && s.mirror.status === 'failed') err += (err ? ' / ' : '') + '镜像刷新失败（不影响主数据）';
    $('p0Error').textContent = err;

    var stopBtn = $('p0Stop');
    var stoppable = status === 'queued' || status === 'running' || status === 'stopping';
    stopBtn.disabled = !stoppable || status === 'stopping' || Boolean(s.stop_requested);
    stopBtn.textContent = status === 'stopping' ? '请求已提交' : '停止更新';

    var terminal = status === 'success' || status === 'failed' || status === 'cancelled' || status === 'skipped';
    lastStatus = status;
    if (terminal && timer) { clearInterval(timer); timer = null; }
    syncTopButton(status);
  }

  function syncTopButton(status) {
    var btn = $('manualDailyTop') || $('manualUpdateBtn');
    var hint = $('dailyTopHint');
    if (!btn) return;
    var busy = status === 'queued' || status === 'running' || status === 'stopping';
    if (busy) {
      btn.textContent = (STATUS_LABEL[status] || status) + '…';
      btn.disabled = true;
      if (hint) hint.textContent = '更新进行中，可查看进度浮层';
    } else {
      btn.textContent = '立即更新';
      btn.disabled = false;
      if (hint) hint.textContent = '点击执行完整更新';
    }
  }

  async function pollRun(runId) {
    try {
      var r = await fetch(API_BASE + '/api/update/' + encodeURIComponent(runId), { cache: 'no-store' });
      if (r.ok) { render(await r.json()); return; }
    } catch (_) {}
  }

  async function pollLatest() {
    try {
      var r = await fetch(API_BASE + '/api/update/status', { cache: 'no-store' });
      if (!r.ok) return;
      var d = await r.json();
      var run = d.run;
      if (run && run.run_id) {
        activeRunId = run.run_id;
        render(run);
      } else {
        syncTopButton('idle');
      }
    } catch (_) {}
  }

  function startPolling(runId) {
    if (timer) clearInterval(timer);
    timer = setInterval(function () {
      if (runId) pollRun(runId); else pollLatest();
    }, POLL_MS);
  }

  async function startUpdate() {
    try {
      var r = await fetch(API_BASE + '/api/update/start', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      var d = await r.json().catch(function () { return {}; });
      if (!r.ok) throw new Error(d.detail || '请求失败');
      if (!d.accepted) {
        if (d.status) syncTopButton(d.status);
        ensureOverlay().style.display = 'block';
        $('p0Status').textContent = d.message || '已有任务运行中，不能重复启动';
        if (d.run_id) { activeRunId = d.run_id; startPolling(d.run_id); }
        return;
      }
      activeRunId = d.run_id;
      render({ run_id: d.run_id, trigger: d.trigger, status: 'queued', started_at: d.started_at,
               progress_percent: 0, stage_details: [], data_cutoff: null });
      startPolling(d.run_id);
    } catch (e) {
      ensureOverlay().style.display = 'block';
      $('p0Status').textContent = '启动失败：' + e.message + '（写入操作请从本地后端页面打开）';
    }
  }

  async function stopUpdate() {
    if (!activeRunId) return;
    try {
      var r = await fetch(API_BASE + '/api/update/stop/' + encodeURIComponent(activeRunId),
        { method: 'POST', headers: { 'Content-Type': 'application/json' } });
      var d = await r.json().catch(function () { return {}; });
      $('p0Status').textContent = d.message || '停止请求已提交';
      $('p0Stop').disabled = true;
    } catch (e) {
      $('p0Status').textContent = '停止请求失败：' + e.message;
    }
  }

  function init() {
    // Rebind the top button to the unified update; the original daily collector
    // remains available in the system-monitor section.
    var top = $('manualDailyTop');
    if (top) {
      var clone = top.cloneNode(true);
      top.parentNode.replaceChild(clone, top);
      clone.textContent = '立即更新';
      clone.title = '执行完整数据更新（采集→研究→发布），更新期间页面持续可读';
      clone.addEventListener('click', startUpdate);
    }
    pollLatest();
    setInterval(pollLatest, 8000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
