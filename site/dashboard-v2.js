/* Dashboard workspace navigation and truthful module states */
(()=>{
 const main=document.querySelector('main.wrap'); if(!main)return;
 const sections=[...main.querySelectorAll(':scope > section.section')];
 const hero=main.querySelector('.hero'),summaryGrid=hero?.nextElementSibling,quality=main.querySelector('#qualityNotice')?.closest('.notice');
 const section=(selector)=>main.querySelector(selector)?.closest('section.section');
 const candidate=section('#candidates'),performance=section('#perf3w'),intraday=section('#intradayRows'),indices=section('#indexCards'),industry=section('#leaders'),scan=section('#manualScan');
 const groups=[
  {id:'market',label:'市场总览',nodes:[hero,summaryGrid,indices,industry]},
  {id:'radar',label:'机会雷达',nodes:[candidate]},
  {id:'research',label:'个股研究',nodes:[candidate],note:'个股卡片展示当前可用的技术证据、观察条件与证据缺口。完整基本面、行业、资金和事件研究接入后在此扩展。'},
  {id:'signals',label:'信号中心',placeholder:true,title:'信号生命周期与触发复核',body:'当前版本尚未接入持久化信号引擎。后续将展示观察中、条件触发待复核、逻辑失效和过期信号，并记录规则版本与触发依据。当前不会生成买入指令，也不会连接券商。'},
  {id:'strategy',label:'策略表现',nodes:[performance],placeholder:true,title:'模拟组合与策略评估',body:'回测与模拟组合尚未接入。未来统计将纳入交易成本、印花税、滑点、涨跌停、停牌、T+1和仓位约束；在有完整历史样本前不展示虚构胜率或收益曲线。'},
  {id:'system',label:'系统监控',nodes:[quality,intraday,scan],placeholder:true,title:'数据质量与服务状态',body:'本页面当前读取 GitHub Pages 静态扫描结果。Mac mini 本地后端、实时任务队列、数据库状态与远程服务健康检查将在本地部署阶段接通。'}
 ];
 const nav=document.createElement('nav');nav.className='workspace-nav';nav.setAttribute('aria-label','研究工作区');
 const panels=document.createElement('div');panels.id='workspacePanels';
 const moved=new Set();
 groups.forEach((g,i)=>{
  const btn=document.createElement('button');btn.className='workspace-tab'+(i===0?' active':'');btn.type='button';btn.textContent=g.label;btn.dataset.panel=g.id;nav.appendChild(btn);
  const panel=document.createElement('section');panel.className='workspace-panel'+(i===0?' active':'');panel.id='panel-'+g.id;
  const heading=document.createElement('div');heading.className='panel-heading';heading.innerHTML='<h2>'+g.label+'</h2><span class="panel-caption">'+(i===0?'市场环境与全局数据':i===1?'动态候选，不设固定名额':i===2?'逐只核查证据和风险':i===3?'观察不等于交易':'研究系统状态')+'</span>';panel.appendChild(heading);
  (g.nodes||[]).forEach(n=>{if(n&&!moved.has(n)){panel.appendChild(n);moved.add(n);}});
  if(g.placeholder){const p=document.createElement('div');p.className='module-placeholder';p.innerHTML='<span class="module-status">待接入真实数据</span><h3>'+g.title+'</h3><p>'+g.body+'</p>';panel.appendChild(p);}
  if(g.id==='research'){const p=document.createElement('div');p.className='card';p.innerHTML='<div class="k">研究范围：本轮已取得历史行情的股票；不代表全市场完整覆盖</div><div class="toolbar"><select id="researchStockSelect" style="min-width:220px;flex:1"><option value="">等待扫描数据</option></select></div><div id="researchStockDetail" class="empty">扫描结果载入后，可在这里逐只查看技术结构、观察价位和证据缺口。</div>';panel.appendChild(p);}
  panels.appendChild(panel);
 });
 // Existing data sections are moved, not cloned, so the current render functions keep working.
 main.insertBefore(nav,main.firstChild);main.insertBefore(panels,nav.nextSibling);
 // Preserve original footer and move it outside the tab panels.
 const foot=main.querySelector('.foot');if(foot){foot.className='workspace-footer';}
 const activate=(id)=>{nav.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x.dataset.panel===id));panels.querySelectorAll('.workspace-panel').forEach(x=>x.classList.toggle('active',x.id==='panel-'+id));};nav.addEventListener('click',e=>{const b=e.target.closest('button[data-panel]');if(b)activate(b.dataset.panel);});panels.addEventListener('click',e=>{if(e.target.id==='openRadarFromResearch')activate('radar');});
 // Keep candidate research available in both opportunity radar and individual research views.
 if(candidate){
  const researchPanel=document.querySelector('#panel-research');
  const intro=document.createElement('div');intro.className='module-placeholder';intro.innerHTML='<span class="module-status">研究档案预览</span><h3>候选个股研究卡片</h3><p>这里同步展示机会雷达中的真实候选卡片。后续将补充财报趋势、行业景气、资金流、公告事件和估值分位，形成逐股完整研究档案。</p>';
  researchPanel.appendChild(intro);
  const mirror=document.createElement('div');mirror.id='researchCandidateMirror';researchPanel.appendChild(mirror);
  const source=document.querySelector('#candidates');
  const sync=()=>{mirror.innerHTML=source.innerHTML;};
  new MutationObserver(sync).observe(source,{childList:true,subtree:true,characterData:true});sync();
 }
 const marketPanel=document.querySelector('#panel-market');
 const breadth=document.createElement('div');breadth.className='card breadth-card';breadth.innerHTML='<div class="top"><b>全市场涨跌广度</b><span class="panel-caption" id="breadthRatio">等待数据</span></div><div class="breadth-track"><span id="breadthUp"></span><span id="breadthFlat"></span><span id="breadthDown"></span></div><div class="breadth-legend"><span id="breadthUpLabel">上涨 —</span><span id="breadthFlatLabel">平盘 —</span><span id="breadthDownLabel">下跌 —</span></div><div class="market-facts" id="marketFacts"></div><div class="market-warnings" id="marketWarnings"></div>';
 if(summaryGrid)summaryGrid.after(breadth);else marketPanel.appendChild(breadth);
 const systemPanel=document.querySelector('#panel-system');
 const sys=document.createElement('div');sys.className='system-grid';sys.id='systemMetrics';sys.innerHTML='<div class="system-item"><span class="panel-caption">行情扫描</span><b>等待数据</b></div><div class="system-item"><span class="panel-caption">历史数据库</span><b>待接入</b></div><div class="system-item"><span class="panel-caption">分析覆盖</span><b>待接入</b></div>';systemPanel.insertBefore(sys,systemPanel.children[2]||null);
 const applyDashboardData=(d)=>{
  const m=d.market||{},total=(Number(m.up_count)||0)+(Number(m.down_count)||0)+(Number(m.flat_count)||0);
  const up=Number(m.up_count)||0,down=Number(m.down_count)||0,flat=Number(m.flat_count)||0;
  if(total>0){document.querySelector('#breadthUp').style.width=(up/total*100)+'%';document.querySelector('#breadthFlat').style.width=(flat/total*100)+'%';document.querySelector('#breadthDown').style.width=(down/total*100)+'%';}
  document.querySelector('#breadthRatio').textContent='涨跌比 '+(down? (up/down).toFixed(2):'—');
  document.querySelector('#breadthUpLabel').textContent='上涨 '+up.toLocaleString();
  document.querySelector('#breadthFlatLabel').textContent='平盘 '+flat.toLocaleString();
  document.querySelector('#breadthDownLabel').textContent='下跌 '+down.toLocaleString();
  const amount=Number(m.total_turnover_yuan);
  document.querySelector('#marketFacts').innerHTML='<div><span>两市成交额</span><b>'+(Number.isFinite(amount)?(amount/1e8).toFixed(0)+'亿元':'—')+'</b></div><div><span>涨停估算</span><b>'+(m.limit_up_proxy??'—')+'</b></div><div><span>跌停估算</span><b>'+(m.limit_down_proxy??'—')+'</b></div><div><span>市场环境</span><b>'+(m.attack_assessment||m.regime||'—')+'</b></div>';
  const gaps=(m.data_gaps||[]);document.querySelector('#marketWarnings').textContent=gaps.length?'数据限制：'+gaps.join('；'):'当前扫描未报告额外数据缺口。';
  const c=d.coverage||{},db=c.database||{};
  document.querySelector('#systemMetrics').innerHTML=[
   ['数据更新时间',d.updated_at||'—'],
   ['行情快照范围',m.universe||'—'],
   ['符合筛选条件',c.eligible_after_filters??'—'],
   ['已完成深度分析',c.analyzed??'—'],
   ['历史库覆盖股票',db.covered_symbols??0],
   ['尚未覆盖股票',c.not_yet_covered??'—'],
   ['估值数据覆盖',c.valuation_covered_eligible??0],
   ['本轮扫描状态',c.partial?'部分覆盖':'完整覆盖/未知'],
   ['运行位置',location.hostname.includes('github.io')?'GitHub Pages 静态前端':'本地/自托管前端']
  ].map(([k,v])=>'<div class="system-item"><span class="panel-caption">'+k+'</span><b>'+String(v)+'</b></div>').join('');
 };
 document.addEventListener('ashare:data-loaded',e=>applyDashboardData(e.detail||{}));
 if(typeof latest!=='undefined'&&latest)applyDashboardData(latest);
 const meta=document.createElement('div');meta.className='workspace-footer';meta.textContent='辰午财经 · A股研究工作台 | 研究信号仅供人工复核 · 不自动下单';main.appendChild(meta);
 
 function fmtPct(v){return v==null||!Number.isFinite(Number(v))?'—':(Number(v)*100).toFixed(2)+'%';}
 function fmtNum(v,d=2){return v==null||!Number.isFinite(Number(v))?'—':Number(v).toFixed(d);}
 function safe(v){return String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 function renderResearch(){
  if(typeof latest==='undefined'||!latest||!Array.isArray(latest.candidates))return;
  const select=document.getElementById('researchStockSelect'),detail=document.getElementById('researchStockDetail');if(!select||!detail)return;
  const rows=latest.candidates.slice().sort((a,b)=>(Number(b.score)||0)-(Number(a.score)||0));
  const previous=select.value;
  select.innerHTML='<option value="">选择一只已分析股票（'+rows.length+'只）</option>'+rows.map(x=>'<option value="'+safe(x.code)+'">'+safe(x.name)+'（'+safe(x.code)+'） · '+safe(x.state)+' · '+fmtNum(x.score,0)+'</option>').join('');
  if(rows.some(x=>String(x.code)===previous))select.value=previous;
  const draw=()=>{
   const x=rows.find(y=>String(y.code)===select.value);
   if(!x){detail.innerHTML='<div class="empty">请选择股票。当前仅展示扫描器已取得历史行情并完成技术计算的样本，不代表全市场已完成研究。</div>';return;}
   const qualifies=['突破临界观察','趋势回撤观察','趋势修复观察'].includes(x.state)&&Number(x.score)>=60;
   detail.innerHTML='<div class="candidate-head"><div><div class="stockname">'+safe(x.name)+' <span class="code">'+safe(x.code)+'</span></div><div class="hint">'+safe(x.state)+' · '+(qualifies?'达到当前雷达展示条件':'未达到机会雷达展示条件')+'</div></div><div class="score">'+fmtNum(x.score,0)+'<div class="k">研究优先级 / 100</div></div></div>'+
    '<div class="metrics"><div class="metric"><span class="k">最新价</span><b>'+fmtNum(x.current_price)+'</b></div><div class="metric"><span class="k">5日涨幅</span><b>'+fmtPct(x.r5)+'</b></div><div class="metric"><span class="k">20日涨幅</span><b>'+fmtPct(x.r20)+'</b></div><div class="metric"><span class="k">60日涨幅</span><b>'+fmtPct(x.r60)+'</b></div><div class="metric"><span class="k">20日均线</span><b>'+fmtNum(x.ma20)+'</b></div><div class="metric"><span class="k">60日均线</span><b>'+fmtNum(x.ma60)+'</b></div><div class="metric"><span class="k">量比</span><b>'+fmtNum(x.volume_ratio)+'</b></div><div class="metric"><span class="k">ATR占比</span><b>'+fmtPct(x.atr_pct)+'</b></div></div>'+
    '<div class="module-placeholder"><h3>当前研究判断</h3><p>'+safe(x.research_thesis)+'</p><p style="margin-top:8px">'+safe(x.reasons)+'</p></div>'+
    '<div class="levels"><div class="level">突破观察条件：<b>'+fmtNum(x.watch_trigger_price)+'</b></div><div class="level">回撤观察区：<b>'+fmtNum(x.pullback_zone_low)+'—'+fmtNum(x.pullback_zone_high)+'</b></div><div class="level">逻辑失效参考：<b>'+fmtNum(x.invalidation_price)+'</b></div></div>'+
    '<div class="notice"><b>证据缺口</b><br>行业：'+safe(x.sector_evidence)+'<br>资金：'+safe(x.fund_flow_evidence)+'<br>事件：'+safe(x.catalyst_evidence)+'<br>财务：'+safe(x.fundamental_evidence)+'<br>估值：'+safe(x.valuation_interpretation)+'</div>'+
    '<p class="risk" style="margin-top:10px"><b>风险：</b>'+safe(x.risks||'扫描规则未标记额外风险，仍需人工复核。')+'</p>'+
    '<p class="panel-caption">数据时点：'+safe(x.as_of||latest.updated_at)+'。评分仅为技术研究优先级，不是上涨概率或交易建议。</p>';
  };
  select.onchange=draw;draw();
 }
 function renderMarketWorkspace(){
  if(typeof latest==='undefined'||!latest)return;
  const panel=document.getElementById('panel-market');if(!panel)return;
  let box=document.getElementById('marketWorkspaceMetrics');
  if(!box){box=document.createElement('div');box.id='marketWorkspaceMetrics';box.className='section';const heading=panel.querySelector('.panel-heading');heading.after(box);}
  const m=latest.market||{},c=latest.coverage||{},up=Number(m.up_ratio)||0,down=Number(m.down_ratio)||0;
  const turnover=m.total_turnover_yuan==null?'—':(Number(m.total_turnover_yuan)/1e12).toFixed(2)+'万亿元';
  const breadth=m.up_count==null?'—':Number(m.up_count).toLocaleString()+'家上涨 / '+Number(m.down_count||0).toLocaleString()+'家下跌';
  const analyzed=Number(c.analyzed)||0,eligible=Number(c.eligible_after_filters)||0,ratio=eligible?Math.min(100,analyzed/eligible*100):0;
  box.innerHTML='<div class="grid"><div class="card"><div class="k">全市场涨跌广度</div><div class="v small">'+(m.breadth==null?'—':(Number(m.breadth)*100).toFixed(1)+'个百分点')+'</div><div class="k">'+breadth+'</div><div style="height:8px;border-radius:8px;background:#29394d;overflow:hidden;margin-top:10px"><div style="height:100%;width:'+(up*100)+'%;background:#42c99a"></div></div><div class="k" style="margin-top:5px">上涨占比 '+(up*100).toFixed(1)+'% · 下跌占比 '+(down*100).toFixed(1)+'%</div></div><div class="card"><div class="k">全市场成交额</div><div class="v small">'+turnover+'</div><div class="k">'+(latest.market?.data_gaps?.some(x=>x.includes('估算'))?'成交额存在估算口径':'以行情源快照统计')+'</div></div><div class="card"><div class="k">行情快照与深度研究</div><div class="v small">'+analyzed+' / '+eligible+'</div><div class="k">已分析 / 符合初筛条件</div><div style="height:8px;border-radius:8px;background:#29394d;overflow:hidden;margin-top:10px"><div style="height:100%;width:'+ratio+'%;background:#79b5ff"></div></div><div class="k" style="margin-top:5px">深度分析覆盖 '+ratio.toFixed(1)+'%</div></div></div><div class="notice">市场判断：'+safe(m.regime)+' · '+safe(m.attack_assessment)+'。涨停/跌停数量为阈值估算，成交额口径可能存在估算；指数和行业数据当前状态见下方模块。</div>';
 }
 window.addEventListener('research-data-updated',()=>{renderResearch();renderMarketWorkspace();});
 setTimeout(()=>{renderResearch();renderMarketWorkspace();},0);
})();
