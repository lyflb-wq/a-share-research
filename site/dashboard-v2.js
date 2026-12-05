/* Dashboard workspace navigation and truthful module states */
(()=>{
 const main=document.querySelector('main.wrap'); if(!main)return;
 const sections=[...main.querySelectorAll(':scope > section.section')];
 const hero=main.querySelector('.hero'),summaryGrid=hero?.nextElementSibling,quality=main.querySelector('#qualityNotice')?.closest('.notice');
 const section=(selector)=>main.querySelector(selector)?.closest('section.section');
 const candidate=section('#candidates'),performance=section('#perf3w'),scan=section('#manualScan'),daily=section('#manualDaily'),manualUpdate=section('#manualUpdate'),environment=section('#marketEnvWorkbench'),opportunity=section('#opportunityWorkbench'),tracking=section('#trackingWorkbench');
 const CAPTIONS={market:'市场环境与全局数据',radar:'动态候选，不设固定名额',opportunities:'四策略独立发现',tracking:'发现→研究→跟踪→更新判断的完整历史',research:'逐只核查证据和风险',ai:'离线任务包，非模型结论',signals:'019 技术观察状态，非 023 实证',strategy:'历史候选未来窗口跟踪',system:'研究系统状态'};
 const groups=[
  // DEV_TASK_033-C 补充验收：原 radar 面板内的“重点候选”是 033-A A3 保留的本地研究资产，
  // 与 71 条正式机会零重叠。迁回市场总览复用原 section 与 render()，不恢复静态“动态候选池”入口。
  {id:'market',label:'市场总览',nodes:[environment,hero,summaryGrid,candidate]},
  {id:'radar',label:'机会雷达',nodes:[]},
  {id:'opportunities',label:'机会发现',nodes:[opportunity]},
  {id:'tracking',label:'机会跟踪',nodes:[tracking]},
   {id:'research',label:'个股研究'},
  {id:'ai',label:'AI研究'},
  // DEV_TASK_033-C: 整页仅展示 2026-12-01 静态扫描快照（无有效状态、无持久化信号、
  // 与研究流程无引用关系），按方案三暂时隐藏入口。面板、渲染函数、底层数据与 API 全部保留。
  {id:'signals',label:'信号中心',hidden:true,placeholder:true,status:'019 技术观察池已接入；023 历史实证单列',title:'信号生命周期与触发复核',body:'本页展示的是 019 扫描生成的技术观察状态（突破、回撤、修复等）和对应价位，不是 DEV_TASK_023 的历史实证结果，也不是已触发的买入信号。023 的 IC、分位收益、NW t 值与成本敏感性请在 <a data-open-panel="signalEvidence" href="#panel-signalEvidence">历史信号实证</a> 查看。条件触发复核、信号历史、规则版本追踪仍待持久化引擎接入；当前不会生成买入指令，也不会连接券商。'},
  {id:'strategy',label:'策略表现',nodes:[performance],placeholder:true,status:'历史跟踪已接入；023 为独立历史实证',title:'模拟组合与策略评估',body:'这里的 3/6/12 周是当前机会表的未来窗口跟踪统计，样本为 0 时显示“待积累”，不能据此得出实证结论。DEV_TASK_023 是基于 2023-12 至 2026-12 全库历史截面的独立研究，样本、口径和统计方法均不同，详见 <a data-open-panel="signalEvidence" href="#panel-signalEvidence">历史信号实证</a>。回测与模拟组合尚未接入，后续纳入交易成本、印花税、滑点、涨跌停、停牌、T+1和仓位约束。'},
  {id:'system',label:'系统监控',nodes:[quality,manualUpdate,scan,daily],placeholder:false,status:'本地 Live API；统一更新走隔离副本，更新期间持续可读',title:'数据质量与服务状态',body:'市场环境、机会发现、机会跟踪、个股驱动与研究数据读取本地后端 Live API；3/6/12 周跟踪仍来自静态扫描快照，页面标注更新时间。顶部“立即更新”为全局入口，自动与手动共用同一编排：先在隔离副本采集与研究，校验通过后原子切换数据版本，更新期间本页持续读取上一版有效数据、后端不中断。进度浮层显示真实阶段与失败原因，可安全停止；自动更新在工作日 15:30/20:30 由常驻后端调度，独立技术信号不阻塞核心链路。'}
 ];
 const nav=document.createElement('nav');nav.className='workspace-nav';nav.setAttribute('aria-label','研究工作区');
 const panels=document.createElement('div');panels.id='workspacePanels';
 const moved=new Set();
 groups.forEach((g,i)=>{
  if(!g.hidden){const btn=document.createElement('button');btn.className='workspace-tab'+(i===0?' active':'');btn.type='button';btn.textContent=g.label;btn.dataset.panel=g.id;nav.appendChild(btn);}
  const panel=document.createElement('section');panel.className='workspace-panel'+(i===0?' active':'');panel.id='panel-'+g.id;
  const heading=document.createElement('div');heading.className='panel-heading';heading.innerHTML='<h2>'+g.label+'</h2><span class="panel-caption">'+CAPTIONS[g.id]+'</span>';panel.appendChild(heading);
  (g.nodes||[]).forEach(n=>{if(n&&!moved.has(n)){panel.appendChild(n);moved.add(n);}});
  if(g.placeholder){const p=document.createElement('div');p.className='module-placeholder';p.innerHTML='<span class="module-status">'+(g.status||'待接入真实数据')+'</span><h3>'+g.title+'</h3><p>'+g.body+'</p>';panel.appendChild(p);}
  if(g.id==='research'){
   const p=document.createElement('div');p.className='card';p.innerHTML='<div class="k" id="researchDbMeta">正在连接 Mac mini 本地历史数据库…</div><div class="toolbar"><select id="researchStockSelect" style="min-width:220px;flex:1"><option value="">正在读取本地股票库…</option></select></div><div id="researchStockDetail" class="empty">个股研究将直接读取 Mac mini DuckDB 中的日线和估值记录。</div>';panel.appendChild(p);
   const rp=document.createElement('div');rp.className='card';rp.id='driverReportCard';rp.style.marginTop='12px';
   rp.innerHTML='<div class="top"><b>个股驱动因素观察报告</b><span class="module-status">本地后端 · 正式库真实数据</span></div>'+
    '<p class="panel-caption">输入股票代码生成估值变化、交易行为与市场环境关联报告。六大因素全部展示；证据不足的项目明确标注，不生成综合评分或买卖指令。</p>'+
    '<div class="toolbar"><input id="driverCodeInput" placeholder="如 300308 或 sh.600410" style="min-width:220px;flex:1"><button id="driverReportBtn">生成报告</button></div>'+
    '<div id="driverReportBody" class="empty">请通过本地后端 http://127.0.0.1:8765/ 打开页面后生成报告。</div>';
   panel.appendChild(rp);
  }
  if(g.id==='ai'){const p=document.createElement('div');p.className='card';p.id='aiResearchPack';p.innerHTML='<div class="top"><b>AI研究任务包</b><span class="module-status">离线生成 · 未调用模型</span></div><p class="panel-caption">数据性质：历史静态快照，不是实时 API；生成时间见下方“扫描时点”。每日成功扫描后自动生成研究材料。API 尚未配置，因此当前没有 AI 模型结论，也不会产生调用费用。</p><div id="aiPackMeta" class="empty">等待下一次成功扫描生成任务包</div><div id="aiPackCandidates"></div><div class="toolbar"><a id="aiPackJson" href="./data/ai_research_pack.json" target="_blank" rel="noopener">查看结构化 JSON</a><a id="aiPackMarkdown" href="./data/ai_research_pack.md" target="_blank" rel="noopener">查看研究任务 Markdown</a></div>';panel.appendChild(p);}
  if(g.id==='signals'){const p=document.createElement('div');p.className='card';p.id='signalWatchList';p.innerHTML='<div class="empty">等待候选研究数据载入</div>';panel.appendChild(p);}
  panels.appendChild(panel);
 });
 // Existing data sections are moved, not cloned, so the current render functions keep working.
 main.insertBefore(nav,main.firstChild);main.insertBefore(panels,nav.nextSibling);
 // Preserve original footer and move it outside the tab panels.
 const foot=main.querySelector('.foot');if(foot){foot.className='workspace-footer';}
 const activate=(id)=>{nav.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x.dataset.panel===id));panels.querySelectorAll('.workspace-panel').forEach(x=>x.classList.toggle('active',x.id==='panel-'+id));};nav.addEventListener('click',e=>{const b=e.target.closest('button[data-panel]');if(b)activate(b.dataset.panel);});panels.addEventListener('click',e=>{const b=e.target.closest('[data-open-panel]');if(b)activate(b.dataset.openPanel);});
 const marketPanel=document.querySelector('#panel-market');
 const breadth=document.createElement('div');breadth.className='card breadth-card';breadth.innerHTML='<div class="top"><b>全市场涨跌广度</b><span class="panel-caption" id="breadthRatio">等待数据</span></div><div class="breadth-track"><span id="breadthUp"></span><span id="breadthFlat"></span><span id="breadthDown"></span></div><div class="breadth-legend"><span id="breadthUpLabel">上涨 —</span><span id="breadthFlatLabel">平盘 —</span><span id="breadthDownLabel">下跌 —</span></div><div class="market-facts" id="marketFacts"></div><div class="market-warnings" id="marketWarnings"></div>';
 if(summaryGrid)summaryGrid.after(breadth);else marketPanel.appendChild(breadth);
 const systemPanel=document.querySelector('#panel-system');
 const sys=document.createElement('div');sys.className='system-grid';sys.id='systemMetrics';sys.innerHTML='<div class="system-item"><span class="panel-caption">行情扫描</span><b>等待数据</b></div><div class="system-item"><span class="panel-caption">历史数据库</span><b>待接入</b></div><div class="system-item"><span class="panel-caption">分析覆盖</span><b>待接入</b></div>';systemPanel.insertBefore(sys,systemPanel.children[2]||null);
 const stampNote=(panelId,text)=>{const p=document.getElementById(panelId);if(!p)return;let n=[...p.children].find(x=>x.classList&&x.classList.contains('snapshot-note'));if(!n){n=document.createElement('div');n.className='snapshot-note';p.insertBefore(n,p.firstChild);}n.textContent=text;};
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
  const c=d.coverage||{},db=d.local_database||c.database||{};
  const sysAt=v=>v?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(v))+' 北京时间':'—';
  document.querySelector('#systemMetrics').innerHTML=[
   ['候选快照时间',sysAt(d.updated_at)],
   ['市场环境接口生成',sysAt(d.api_generated_at)],
   ['行情快照时间',m.spot_as_of?sysAt(m.spot_as_of):'—'],
   ['行情数据源',m.spot_source||'—'],
   ['快照缓存年龄',m.spot_cache_age_minutes==null?'—':m.spot_cache_age_minutes+'分钟'],
   ['行情快照范围',m.universe||'—'],
   ['符合筛选条件',c.eligible_after_filters??'—'],
   ['本轮已分析股票',c.analyzed??'—'],
   ['历史库覆盖股票（实时接口）',db.covered_symbols??'—'],
   ['历史行情最新交易日（实时接口）',db.last_trade_date||'—'],
   ['尚未覆盖股票（候选快照）',c.not_yet_covered??'—'],
   ['估值数据覆盖（候选快照）',c.valuation_covered_eligible??'—'],
   ['估值快照最新日期',db.valuation_last_date||c.valuation?.latest_date||'—'],
   ['候选快照库覆盖股票',c.database?.covered_symbols??'—'],
   ['本轮已分析比例',Number(c.eligible_after_filters)>0?(Number(c.analyzed||0)/Number(c.eligible_after_filters)*100).toFixed(1)+'%':'—'],
   ['候选快照库覆盖率',Number(c.eligible_after_filters)>0?(Number(c.database_covered_eligible||0)/Number(c.eligible_after_filters)*100).toFixed(1)+'%':'—'],
   ['实时补查数量（候选快照）',c.live_fallback_analyzed??'—'],
   ['成交额口径',c.amount_estimated?'换手率与流通市值估算':'行情源成交额字段'],
   ['候选扫描状态',c.partial?'部分覆盖':'完整覆盖/未知']
  ].map(([k,v])=>'<div class="system-item"><span class="panel-caption">'+k+'</span><b>'+String(v)+'</b></div>').join('');
  const fmtAt=v=>v?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(v))+' 北京时间':'时间未知';
  const snapAt=fmtAt(d.updated_at);
  stampNote('panel-market','数据性质：市场环境工作台读取本地 Live API；“重点候选”与概要候选数量来自静态扫描快照（'+snapAt+'），不是当前有效机会或实时价格。');
  stampNote('panel-radar','数据性质：重点候选来自静态扫描快照（'+snapAt+'），不是本工作台实时结果。');
  stampNote('panel-strategy','数据性质：3/6/12 周为机会表未来窗口跟踪统计（静态扫描快照 '+snapAt+'），样本为 0 时不是实证结论；DEV_TASK_023 独立历史实证见“历史信号实证”。');
  stampNote('panel-system','数据性质：历史库覆盖与最新交易日来自本地实时接口；已分析比例、估值覆盖、补查与扫描状态来自候选快照（'+snapAt+'）。');
 };
 document.addEventListener('ashare:data-loaded',e=>applyDashboardData(e.detail||{}));
 if(typeof latest!=='undefined'&&latest)applyDashboardData(latest);
 const meta=document.createElement('div');meta.className='workspace-footer';meta.textContent='辰午财经 · A股研究工作台';main.appendChild(meta);
 
 async function loadAIPack(){
  const meta=document.getElementById('aiPackMeta'),host=document.getElementById('aiPackCandidates');if(!meta||!host)return;
  try{
   const response=await fetch('./data/ai_research_pack.json?t='+Date.now(),{cache:'no-store'});
   if(!response.ok)throw new Error('任务包尚未生成');
   const pack=await response.json(),rows=pack.candidates||[];
   meta.className='panel-caption';
   meta.innerHTML='扫描时点：'+safe(pack.scan_as_of||'未知')+' · 候选：'+rows.length+'只 · 市场：'+safe(pack.market?.regime||'未知')+' / '+safe(pack.market?.attack_assessment||'未知')+'<br>证据指纹：'+safe((pack.evidence_fingerprint||'').slice(0,20))+'…';
   host.innerHTML=rows.length?'<div class="tablebox" style="margin-top:12px"><table><thead><tr><th>股票</th><th>状态</th><th>研究优先级</th><th>扫描判断</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+safe(x.name)+' ('+safe(x.code)+')</td><td>'+safe(x.state)+'</td><td>'+safe(x.score)+'</td><td>'+safe(x.research_thesis||'—')+'</td></tr>').join('')+'</tbody></table></div>':'<div class="empty">本轮没有达到技术观察条件的候选，不为凑数补充股票。</div>';
  }catch(error){meta.className='empty';meta.textContent='AI研究任务包暂不可用：'+error.message;host.innerHTML='';}
 }
 function fmtPct(v){return v==null||!Number.isFinite(Number(v))?'—':(Number(v)*100).toFixed(2)+'%';}
 function fmtNum(v,d=2){return v==null||!Number.isFinite(Number(v))?'—':Number(v).toFixed(d);}
 function safe(v){return String(v??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
 const LOCAL_DATABASE_API=(location.hostname==='127.0.0.1'||location.hostname==='localhost')?location.origin:'https://mac-mini.tail3b4bf7.ts.net';
 const API_BASE=window.ASHARE_API_BASE??'';
 if(!LOCAL_ORIGIN){
  const nativeFetch=window.fetch.bind(window);
  window.fetch=function(url,init){
   if(init&&String(init.method||'GET').toUpperCase()!=='GET')return Promise.reject(new Error('写入操作需通过 http://127.0.0.1:8765/ 打开；GitHub Pages 仅提供实时只读数据'));
   return nativeFetch(url,init);
  };
 }
 let researchStocks=[];
 let researchLoadToken=0;
 function miniChart(rows,key,label){
  const values=rows.map(r=>Number(r[key])).filter(v=>Number.isFinite(v));
  if(values.length<2)return '<div class="empty">'+label+'：有效数据不足</div>';
  const w=760,h=170,pad=12,min=Math.min(...values),max=Math.max(...values),span=max-min||1;
  const points=values.map((v,i)=>(pad+i*(w-2*pad)/(values.length-1)).toFixed(1)+','+(h-pad-(v-min)*(h-2*pad)/span).toFixed(1)).join(' ');
  return '<div style="margin:12px 0"><div class="panel-caption">'+label+' · 最低 '+fmtNum(min)+' · 最高 '+fmtNum(max)+'</div><svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="'+label+'" style="width:100%;height:auto;background:#0e1928;border-radius:8px"><polyline fill="none" stroke="#68a7ff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="'+points+'"/></svg></div>';
 }
 async function loadResearchDatabase(){
  const select=document.getElementById('researchStockSelect'),detail=document.getElementById('researchStockDetail'),meta=document.getElementById('researchDbMeta');
  if(!select||!detail||!meta)return;
  const token=++researchLoadToken;
  meta.textContent='正在读取 Mac mini DuckDB 股票目录…';
  try{
   const response=await fetch(LOCAL_DATABASE_API+'/api/database/stocks?limit=5000',{cache:'no-store'});
   if(!response.ok)throw new Error('本地股票目录接口 HTTP '+response.status);
   const data=await response.json();
   if(token!==researchLoadToken)return;
   researchStocks=data.items||[];
   meta.textContent='数据源：Mac mini 本地 DuckDB · 已覆盖 '+researchStocks.length+' 只 · 仅列出数据库中真实存在历史记录的证券';
   const previous=select.value;
   select.innerHTML='<option value="">选择一只本地数据库股票（'+researchStocks.length+'只）</option>'+researchStocks.map(x=>'<option value="'+safe(x.code)+'">'+safe(x.name||'未命名')+'（'+safe(x.code)+'） · '+safe(x.last_trade_date||'无日期')+'</option>').join('');
   if(researchStocks.some(x=>String(x.code)===previous))select.value=previous;
   if(select.value)await drawResearchStock(select.value,token);
   else detail.innerHTML='<div class="empty">请选择股票。当前本地数据库实际覆盖 '+researchStocks.length+' 只；未入库证券不会出现在此列表中。</div>';
  }catch(error){
   if(token!==researchLoadToken)return;
   meta.textContent='本地数据库连接失败：'+error.message;
   detail.innerHTML='<div class="empty">无法读取 Mac mini 历史数据库。请确认 Mac mini 后端、Tailscale 和只读网关在线。</div>';
   select.innerHTML='<option value="">本地数据库暂不可用</option>';
  }
 }
 async function drawResearchStock(code,token){
  const detail=document.getElementById('researchStockDetail');
  const stock=researchStocks.find(x=>String(x.code)===String(code));
  if(!stock||!detail)return;
  detail.innerHTML='<div class="empty">正在读取 '+safe(stock.name)+'（'+safe(stock.code)+'）的历史行情和估值记录…</div>';
  try{
   const [historyResponse,valuationResponse]=await Promise.all([
    fetch(LOCAL_DATABASE_API+'/api/database/history/'+encodeURIComponent(code)+'?limit=250',{cache:'no-store'}),
    fetch(LOCAL_DATABASE_API+'/api/database/valuation/'+encodeURIComponent(code)+'?limit=250',{cache:'no-store'}).catch(()=>null)
   ]);
   if(token!==researchLoadToken)return;
   if(!historyResponse.ok)throw new Error('历史行情接口 HTTP '+historyResponse.status);
   const history=await historyResponse.json();
   let valuation=null,valuationError='';
   if(valuationResponse&&valuationResponse.ok)valuation=await valuationResponse.json();
   else valuationError='该证券目前没有可用的估值历史记录';
   const bars=history.items||[],vals=valuation?.items||[],latestBar=bars[bars.length-1]||{},latestVal=vals[vals.length-1]||{};
   const historyRows=bars.slice(-12).reverse().map(r=>'<tr><td>'+safe(r.trade_date)+'</td><td>'+fmtNum(r.open)+'</td><td>'+fmtNum(r.high)+'</td><td>'+fmtNum(r.low)+'</td><td>'+fmtNum(r.close)+'</td><td>'+fmtNum(r.pct_change)+'</td><td>'+(r.amount==null?'—':(Number(r.amount)/1e8).toFixed(2)+'亿')+'</td></tr>').join('');
   const valuationMetrics=[
    ['PE-TTM',fmtNum(latestVal.pe_ttm)],['PB-MRQ',fmtNum(latestVal.pb_mrq)],
    ['PS-TTM',fmtNum(latestVal.ps_ttm)],['PCF-TTM',fmtNum(latestVal.pcf_ncf_ttm)],
    ['换手率',latestVal.turnover_rate==null?'—':fmtNum(latestVal.turnover_rate)+'%'],
    ['估值日期',latestVal.trade_date||'—']
   ].map(([k,v])=>'<div class="metric"><span class="k">'+k+'</span><b>'+v+'</b></div>').join('');
   detail.innerHTML='<div class="candidate-head"><div><div class="stockname">'+safe(stock.name||'未命名')+' <span class="code">'+safe(stock.code)+'</span></div><div class="panel-caption">数据来源：Mac mini 本地 DuckDB · BaoStock · 非静态候选快照</div></div><div class="score">'+fmtNum(latestBar.close)+'<div class="k">最新收盘价</div></div></div>'+
    '<div class="metrics"><div class="metric"><span class="k">日线记录</span><b>'+history.count+'</b></div><div class="metric"><span class="k">日线起始</span><b>'+safe(history.first_trade_date)+'</b></div><div class="metric"><span class="k">日线最新</span><b>'+safe(history.last_trade_date)+'</b></div><div class="metric"><span class="k">估值记录</span><b>'+(valuation?.count??0)+'</b></div></div>'+
    miniChart(bars,'close','收盘价历史（最近最多250个交易日）')+
    '<h3>最新估值快照</h3><div class="metrics">'+valuationMetrics+'</div>'+
    (valuation?miniChart(vals.filter(x=>x.pe_ttm!=null&&Number(x.pe_ttm)>0),'pe_ttm','PE-TTM历史（正值）'):'<div class="notice">'+safe(valuationError)+'</div>')+
    '<h3>最近12个交易日</h3><div class="tablebox"><table><thead><tr><th>日期</th><th>开盘</th><th>最高</th><th>最低</th><th>收盘</th><th>涨跌幅</th><th>成交额</th></tr></thead><tbody>'+historyRows+'</tbody></table></div>'+
    '<p class="panel-caption" style="margin-top:10px">行情记录 '+safe(history.first_trade_date)+' 至 '+safe(history.last_trade_date)+'；估值最新日期 '+safe(valuation?.last_trade_date||'暂无')+'。图表和表格直接来自本地数据库查询，不是扫描器静态候选字段。</p>';
  }catch(error){
   if(token!==researchLoadToken)return;
   detail.innerHTML='<div class="empty">读取个股数据库记录失败：'+safe(error.message)+'</div>';
  }
 }
 function renderResearch(){
  const select=document.getElementById('researchStockSelect');
  if(!select)return;
  select.onchange=()=>{const token=researchLoadToken;drawResearchStock(select.value,token);};
  loadResearchDatabase();
 }
 function driverJudgeRows(items){
  if(!items||!items.length)return '<div class="panel-caption">暂无</div>';
  return items.map(x=>'<div class="evidence-row"><div class="evidence-row-head"><span class="evidence-state">'+safe(x.grade||'FACT')+'</span></div><div class="evidence-row-detail">'+safe(x.text||x.item||'')+'</div><details class="evidence-source"><summary>数据追溯</summary><pre>'+safe(JSON.stringify(x.trace||x.reason||{},null,2))+'</pre></details></div>').join('');
 }
 function renderDriverReport(r){
  const body=document.getElementById('driverReportBody');if(!body)return;
  if(!r||r.status!=='ok'){body.className='empty';body.textContent='报告不可用：'+(r?.detail||'未知原因');return;}
  body.className='';
  const o=r.overview,v=r.valuation_change,t=r.trading_behavior,m=r.market_environment_link,e=r.driver_evidence,j=r.judgements;
  const pct=x=>x==null?'—':Number(x).toFixed(2)+'%';
  const val=x=>x==null?'—':Number(x).toFixed(3);
  const pctRaw=x=>x==null?'—':Number(x).toFixed(3)+'%';
  const money=x=>x==null?'—':(Number(x)/1e8).toFixed(2)+'亿元';
  const metric=(k,x)=>'<div class="metric"><span class="k">'+safe(k)+'</span><b>'+safe(x)+'</b></div>';
  const indicators=Object.values(v.indicators||{});
  const valRows=indicators.map(x=>'<tr><td>'+safe(x.label)+'</td><td>'+val(x.latest_valid.value)+'<div class="panel-caption">'+safe(x.latest_valid.date)+'</div></td><td>'+pct(x.changes.change_20d.value_pct)+'</td><td>'+pct(x.historical_quantile.percentile)+'<div class="panel-caption">'+safe(x.historical_quantile.sample_count)+' 个有效样本 · '+safe(x.historical_quantile.window_note)+'</div></td><td>'+safe(x.direction)+'</td></tr>').join('');
  const factorRows=Object.values(e.factors||{}).map(f=>'<div class="evidence-row"><div class="evidence-row-head"><b>'+safe(f.label)+'</b><span class="evidence-state">'+safe(f.status)+'</span></div><div class="evidence-row-detail">'+(f.available.length?'可用证据：'+f.available.map(safe).join('；'):'无可用证据')+'</div><div class="evidence-row-detail">缺失：'+f.missing.map(safe).join('、')+'</div><div class="evidence-source">'+safe(f.note)+'</div></div>').join('');
  const limits=(t.activity.limits||[]).map(x=>'<li>'+safe(x)+'</li>').join('');
  const unans=(j.unanswerable||[]).map(x=>'<li>'+safe(x.item)+'：'+safe(x.reason)+'</li>').join('');
  const needed=(j.evidence_needed||[]).map(x=>'<li>'+safe(x)+'</li>').join('');
  const marketHtml=m.status==='ok'?
   '<div class="metrics">'+metric('市场状态',safe(m.market_state))+metric('市场分析日',safe(m.market_analysis_date))+metric('共同交易日',m.common_sessions)+metric('个股20日',pct(m.relative_performance.stock_20d_pct))+metric('市场20日',pct(m.relative_performance.market_20d_pct))+metric('相对强弱',pct(m.relative_performance.excess_pct)+' 个百分点')+metric('日相关系数',val(m.daily_correlation.pearson_r))+metric('相关样本',m.daily_correlation.sample_sessions)+'</div><p class="panel-caption">'+safe(m.daily_correlation.note)+' '+safe(m.coverage_rule)+'</p>':
   '<div class="empty">'+safe(m.reason||'市场环境关联不可用')+'</div>';
  const fin=r.financial_fundamentals||{};
  const finHtml=fin.status==='ok'?
   '<div class="metrics">'+
    metric('报告期',safe(fin.data_cutoff))+metric('公告日',safe(fin.published_at))+metric('数据来源',safe(fin.source||'东财 via AKShare'))+
    metric('收入累计同比',pct(fin.profitability.revenue_yoy_cum))+metric('归母净利同比',pct(fin.profitability.parent_np_yoy_cum))+
    metric('扣非净利同比',pct(fin.profitability.deduct_np_yoy_cum))+metric('毛利率',pct(fin.profitability.gross_margin_cum))+
    metric('净利率',pct(fin.profitability.net_margin_cum))+metric('ROE',pct(fin.profitability.roe_cum))+
    metric('经营现金流/净利',val(fin.quality.cfo_to_parent_np))+metric('应收同比',pct(fin.quality.accounts_receivable_yoy))+
    metric('存货同比',pct(fin.quality.inventory_yoy))+metric('资产负债率',pct(fin.risk.debt_ratio))+
    metric('流动比率',val(fin.risk.current_ratio))+metric('速动比率',val(fin.risk.quick_ratio))+
    metric('货币资金/短债',val(fin.risk.cash_to_short_term_debt))+
    '</div><p class="panel-caption">口径：合并报表；单季度=累计差分（Q1直接用，Q2=H1-Q1，Q3=Q3累计-H1，Q4=全年-Q3累计），资产负债表为时点值不差分。报告期数：利润表 '+safe(fin.period_count.income)+' / 资产负债表 '+safe(fin.period_count.balance)+' / 现金流 '+safe(fin.period_count.cashflow)+'。</p>'+
    '<div class="evidence-grid">'+driverJudgeRows((fin.judgements.facts||[]).map(x=>({text:x.conclusion,grade:'FACT',trace:x.trace})))+driverJudgeRows((fin.judgements.inferences||[]).map(x=>({text:x.conclusion,grade:'INFERENCE',trace:x.trace})))+driverJudgeRows((fin.judgements.hypotheses||[]).map(x=>({text:x.conclusion,grade:'HYPOTHESIS',trace:x.trace||x.reason})))+'</div>'+
    '<p class="panel-caption"><b>无法判断：</b></p><ul class="panel-caption">'+(fin.judgements.unknowns||[]).map(x=>'<li>'+safe(x)+'</li>').join('')+'</ul>'+
    '<p class="panel-caption"><b>历史可用性：</b>'+safe(fin.history_note)+'</p>':
   '<div class="empty">'+safe(fin.reason||'财务数据尚未接入，不生成空白分析')+'</div>';
  const ind=r.industry_analysis||{};
  const cls=ind.classification||{},mk=ind.market_performance||{},lp=ind.operating_landscape||{},cmp=ind.stock_industry_comparison||{};
  const indRows=(lp.indicators||[]).map(x=>'<tr><td>'+safe(x.indicator_code)+'</td><td>'+safe(x.value)+' '+safe(x.unit)+'</td><td>'+safe(x.period_end)+'</td><td>'+safe(x.source)+'</td><td>'+safe(x.direction_note)+'</td></tr>').join('');
  const indHtml=ind.status==='ok'?
   '<div class="metrics">'+
    metric('行业归属',safe(cls.industry_name))+metric('申万代码',safe(cls.industry_code))+
    metric('分类生效',safe(cls.effective_date))+metric('分类标准',safe(cls.classification_standard))+
    metric('行业分析日',safe(mk.analysis_date))+metric('行业20日收益',pct((mk.price||{}).return_20d_pct))+
    metric('成分上涨占比',pct((mk.breadth||{}).up_ratio_pct))+metric('成分数',(mk.breadth||{}).members)+
    metric('行业PE中位',val((mk.valuation||{}).pe_median))+metric('行业PB中位',val((mk.valuation||{}).pb_median))+
    '</div><p class="panel-caption">行业指数：'+safe(mk.index_code)+'（'+safe(mk.index_source)+'）。'+safe((mk.breadth||{}).note)+'</p>'+
    '<p class="panel-caption"><b>经营景气证据：</b>'+safe(lp.evidence_status)+'。行业指数表现不等同于经营景气改善。</p>'+
    ((lp.indicators||[]).length?'<div class="tablebox"><table><thead><tr><th>行业指标</th><th>最新值</th><th>统计期</th><th>来源</th><th>方向含义</th></tr></thead><tbody>'+indRows+'</tbody></table></div>':'')+
    ((lp.missing||[]).length?'<ul class="panel-caption">'+(lp.missing||[]).map(x=>'<li>'+safe(x)+'</li>').join('')+'</ul>':'')+
    '<p class="panel-caption"><b>个股与行业比较：</b>'+safe(cmp.comparison_state)+'。'+safe(cmp.reasoning)+'</p>'+
    '<p class="panel-caption"><b>可用时间限制：</b>'+safe(ind.availability_note)+'</p>':
   '<div class="empty">'+safe(ind.reason||'该股票不在行业样本范围或行业数据未接入')+'</div>';
  body.innerHTML='<div class="metrics">'+
   metric('股票',safe(o.name)+'（'+safe(o.code)+'）')+metric('分析日',safe(o.analysis_date))+
   metric('行情最新',safe(o.bar.latest_trade_date))+metric('估值最新',safe(o.valuation.latest_trade_date||'无'))+
   metric('行情记录',o.coverage.bar_rows_up_to_as_of+' / '+o.bar.rows_total)+
   metric('估值记录',o.coverage.valuation_rows_up_to_as_of+' / '+o.valuation.rows_total)+
   metric('重叠交易日',o.coverage.overlap_days)+metric('数据类别',safe(o.data_class))+'</div>'+
   '<p class="panel-caption">分析日口径：'+safe(o.analysis_date_basis)+'。数据异常：'+(o.data_anomalies.length?o.data_anomalies.map(safe).join('；'):'无')+'</p>'+
   '<h3 style="margin-top:14px">估值变化</h3><div class="tablebox"><table><thead><tr><th>指标</th><th>最新有效值</th><th>20日变化</th><th>历史分位</th><th>方向</th></tr></thead><tbody>'+valRows+'</tbody></table></div><p class="panel-caption">'+safe(v.conclusion_scope)+'</p>'+
   '<h3 style="margin-top:14px">交易行为变化</h3><div class="metrics">'+
   metric('5日收益',pct(t.price_performance_pct[5]))+metric('20日收益',pct(t.price_performance_pct[20]))+metric('60日收益',pct(t.price_performance_pct[60]))+
   metric('成交额',money(t.amount.latest_yuan))+metric('较20日均值',pct(t.amount.latest_vs_20d_avg_pct))+
   metric('换手率',pctRaw(t.turnover.latest_pct))+metric('换手分位',pct(t.turnover.percentile_in_history))+
   metric('ATR14占比',pct(t.volatility.atr14_pct_of_price))+metric('波动变化',pct(t.volatility.std_change_pct))+'</div>'+
   '<p class="panel-caption">趋势节奏：'+safe(t.trend.acceleration)+'。限制：</p><ul class="panel-caption">'+limits+'</ul>'+
   '<h3 style="margin-top:14px">市场环境关联</h3>'+marketHtml+
   '<h3 style="margin-top:14px">财务基本面与盈利质量</h3>'+finHtml+
   '<h3 style="margin-top:14px">行业归属与景气</h3>'+indHtml+
   '<h3 style="margin-top:14px">六大驱动因素证据状态</h3><div class="evidence-grid">'+factorRows+'</div>'+
   '<h3 style="margin-top:14px">研究判断</h3><div class="evidence-grid">'+driverJudgeRows(j.facts||[])+driverJudgeRows(j.inferences||[])+driverJudgeRows(j.hypotheses||[])+'</div>'+
   '<p class="panel-caption"><b>当前无法判断：</b></p><ul class="panel-caption">'+unans+'</ul>'+
   '<p class="panel-caption"><b>后续需补充证据：</b></p><ul class="panel-caption">'+needed+'</ul>'+
   '<p class="panel-caption">'+safe(j.disclaimer)+' 历史持久化：'+safe((r.persistence||{}).new_records??0)+' 条新增记录。</p>';
 }
 async function generateDriverReport(){
  const input=document.getElementById('driverCodeInput'),body=document.getElementById('driverReportBody'),btn=document.getElementById('driverReportBtn');
  if(!input||!body||!btn)return;
  const code=(input.value||'').trim();
  if(!code){body.className='empty';body.textContent='请输入股票代码';return;}
  if(!['127.0.0.1','localhost'].includes(location.hostname)){body.className='empty';body.textContent='个股驱动报告接口只在本地后端可用，请从 http://127.0.0.1:8765/ 打开页面';return;}
  btn.disabled=true;btn.textContent='生成中…';body.className='empty';body.textContent='正在从正式库读取真实数据并生成报告…';
  try{
   const resp=await fetch(API_BASE+'/api/stock-driver/report/'+encodeURIComponent(code)+'?t='+Date.now(),{cache:'no-store'});
   const data=await resp.json().catch(()=>({}));
   if(!resp.ok)throw new Error(data.detail||('HTTP '+resp.status));
   renderDriverReport(data);
  }catch(error){body.className='empty';body.textContent='报告生成失败：'+error.message;}
  finally{btn.disabled=false;btn.textContent='生成报告';}
 }
 document.getElementById('driverReportBtn')?.addEventListener('click',generateDriverReport);
 function renderSignals(){
  if(typeof latest==='undefined'||!latest||!Array.isArray(latest.candidates))return;
  const host=document.getElementById('signalWatchList');if(!host)return;
  const rows=latest.candidates;
  const watch=rows.filter(x=>['突破临界观察','趋势回撤观察','趋势修复观察'].includes(x.state))
   .sort((a,b)=>(Number(b.score)||0)-(Number(a.score)||0));
  const counts=['突破临界观察','趋势回撤观察','趋势修复观察','短线过热','等待方向确认','中期趋势偏弱']
   .map(state=>({state,count:rows.filter(x=>x.state===state).length}));
  const table=watch.slice(0,30).map(x=>'<tr><td>'+safe(x.name)+'<div class="panel-caption">'+safe(x.code)+'</div></td><td>'+safe(x.state)+'</td><td>'+fmtNum(x.current_price)+'</td><td>'+fmtNum(x.watch_trigger_price)+'</td><td>'+fmtNum(x.pullback_zone_low)+'—'+fmtNum(x.pullback_zone_high)+'</td><td>'+fmtNum(x.invalidation_price)+'</td><td>'+fmtNum(x.score,0)+'</td></tr>').join('');
  host.innerHTML='<div class="k">技术观察池：'+watch.length+'只 · 本轮已分析：'+rows.length+'只</div><div class="metrics">'+counts.map(x=>'<div class="metric"><span class="k">'+x.state+'</span><b>'+x.count+'</b></div>').join('')+'</div><div class="tablebox" style="margin-top:12px"><table><thead><tr><th>股票</th><th>观察状态</th><th>现价</th><th>突破观察价</th><th>回撤观察区</th><th>失效参考</th><th>优先级</th></tr></thead><tbody>'+(table||'<tr><td colspan="7" class="empty">当前没有符合观察状态的候选，不为凑数而生成信号。</td></tr>')+'</tbody></table></div><p class="panel-caption" style="margin-top:10px">以上为扫描器生成的技术观察状态，不是已触发买入信号。价格条件需要新鲜行情复核；评分是研究优先级，不是上涨概率。数据时间：'+safe(latest.updated_at)+'</p>';
 }
 document.addEventListener('ashare:data-loaded',()=>{renderResearch();renderSignals();loadAIPack();});
 setTimeout(()=>{renderResearch();renderSignals();loadAIPack();},0);

 // ---- DEV_TASK_019: opportunity discovery workbench ----
 const OPP_LABEL={turnaround:'困境反转',value:'价值低估',growth:'成长',institutional_flow:'机构资金布局'};
 const OPP_GRADE_CLASS={FACT:'complete',INFERENCE:'partial',HYPOTHESIS:'missing'};
 let oppItems=[],oppSelected=null;
 const oppSet=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=v;};
 function oppEvidence(items){
  if(!items||!items.length)return '<div class="panel-caption">暂无</div>';
  return items.map(x=>{
   const grade=x.grade||'FACT',text=x.text||x.conclusion||'';
   const trace=x.trace?('<div class="evidence-source">来源：'+safe(x.source||'')+' · 追溯：'+safe(typeof x.trace==='string'?x.trace:JSON.stringify(x.trace))+'</div>'):'';
   const reason=x.reason?('<div class="evidence-source">限制：'+safe(x.reason)+'</div>'):'';
   return '<div class="evidence-row"><div class="evidence-row-head"><span class="evidence-state '+safe(OPP_GRADE_CLASS[grade]||'')+'">'+safe(grade)+'</span></div><div class="evidence-row-detail">'+safe(text)+'</div>'+trace+reason+'</div>';
  }).join('');
 }
 function oppListItems(items){
  const rows=items.map(x=>{
   const v=x.valuation_price_state||{},f=x.financial_state||{};
   const proxy=x.institution_evidence_mode==='proxy_only'?'<span class="panel-caption"> · 代理信号</span>':'';
   return '<tr data-oppid="'+safe(x.opportunity_id||'')+'" style="cursor:pointer"><td><b>'+safe(x.stock_name||'—')+'</b><div class="panel-caption">'+safe(x.plain_code||x.code)+'</div></td><td>'+safe(OPP_LABEL[x.strategy]||x.strategy)+proxy+'</td><td>'+safe(x.discovery_date)+'</td><td>'+safe(x.status_label||x.status)+'</td><td>'+safe(x.priority_tier||'C')+' / '+safe(x.evidence_completeness)+'</td><td>'+safe(v.close)+' · PE '+safe(v.pe_ttm)+' · 分位 '+safe(v.pe_percentile_250d==null?'—':(Number(v.pe_percentile_250d)*100).toFixed(1)+'%')+'</td><td>'+safe((x.trigger_conditions||[])[0]||'—')+'</td></tr>';
  }).join('');
  return '<table><thead><tr><th>股票</th><th>策略</th><th>发现日</th><th>状态</th><th>优先级/证据</th><th>价格与估值</th><th>主要触发</th></tr></thead><tbody>'+(rows||'<tr><td colspan="7" class="empty">当前没有达到研究标准的机会；系统不为凑数降低条件。</td></tr>')+'</tbody></table>';
 }
 function renderOpportunityList(){
  const host=document.getElementById('oppList');if(!host)return;
  host.innerHTML=oppListItems(oppItems);
  host.querySelectorAll('tr[data-oppid]').forEach(row=>row.addEventListener('click',()=>openOpportunityDetail(row.dataset.oppid)));
 }
 async function loadOpportunitySummary(){
  try{
   const r=await fetch(API_BASE+'/api/opportunities/summary?t='+Date.now(),{cache:'no-store'});
   const d=await r.json().catch(()=>({}));
   if(!r.ok||d.status!=='ok'){oppSet('oppScanStatus',d.reason||'尚未生成机会扫描');return;}
   oppSet('oppScanStatus','扫描完成 · '+safe(d.market_regime||'市场环境未知'));
   oppSet('oppCutoff',d.data_cutoff);oppSet('oppGenerated',d.generated_at?new Date(d.generated_at).toLocaleString('zh-CN',{hour12:false}):'—');
   const s=d.stats||{},counts=d.opportunity_counts_all_time||{};
   const n=k=>Number(((s[k]||{}).scanned)||0);
   oppSet('oppCountTurnaround',counts.turnaround??((s.turnaround||{}).candidates??0));
   oppSet('oppCountValue',counts.value??((s.value||{}).candidates??0));
   oppSet('oppCountGrowth',counts.growth??((s.growth||{}).candidates??0));
   oppSet('oppCountFlow',counts.institutional_flow??((s.institutional_flow||{}).candidates??0));
   oppSet('oppScanned',n('turnaround')+'只 · 数据资格：财务/行业不可严格回测');
  }catch(e){oppSet('oppScanStatus','扫描概况读取失败：'+e.message);}
 }
 async function loadOpportunityList(){
    const strategy=document.getElementById('oppStrategy')?.value||'',status=document.getElementById('oppStatus')?.value||'',day=document.getElementById('oppDate')?.value||'';
  const params=new URLSearchParams({limit:'300'});
  if(strategy)params.set('strategy',strategy);if(status)params.set('status',status);if(day)params.set('discovered_on',day);
  try{
   const r=await fetch(API_BASE+'/api/opportunities?'+params.toString()+'&t='+Date.now(),{cache:'no-store'});
   const d=await r.json().catch(()=>({}));
   if(!r.ok||d.status!=='ok'){oppItems=[];renderOpportunityList();return;}
   oppItems=d.items||[];renderOpportunityList();
  }catch(e){oppItems=[];renderOpportunityList();}
 }
 async function openOpportunityDetail(id){
  const host=document.getElementById('oppDetail');if(!host||!id)return;
  oppSelected=id;host.innerHTML='<div class="empty">正在读取机会完整证据…</div>';
  try{
   const r=await fetch(API_BASE+'/api/opportunities/'+encodeURIComponent(id)+'?t='+Date.now(),{cache:'no-store'});
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.detail||('HTTP '+r.status));
   const v=d.valuation_price_state||{},f=d.financial_state||{},q=d.data_quality||{},hist=d.status_history||[];
   const factors=(d.driver_factors||[]).map(x=>'<div class="evidence-row"><div class="evidence-row-head"><b>'+safe(x.factor)+'</b><span class="evidence-state">'+safe(x.status)+'</span></div><div class="evidence-row-detail">可用：'+safe((x.available||[]).join('；')||'无')+'</div><div class="evidence-row-detail">缺失：'+safe((x.missing||[]).join('；')||'无')+'</div></div>').join('');
   const list=(arr,key)=>'<ul class="panel-caption">'+(arr||[]).map(x=>'<li>'+safe(key?x[key]:x)+'</li>').join('')+'</ul>';
   host.innerHTML='<div class="top"><div><b>'+safe(d.stock_name)+'（'+safe(d.plain_code)+'） · '+safe(OPP_LABEL[d.strategy]||d.strategy)+'</b><div class="panel-caption">发现日 '+safe(d.discovery_date)+' · 数据截止 '+safe(d.data_cutoff)+' · 状态 '+safe(d.status_label)+'</div></div><span class="panel-caption">优先级 '+safe(d.priority_tier)+' · 证据 '+safe(d.evidence_completeness)+'</span></div>'+
    '<div class="metrics"><div class="metric"><span class="k">现价</span><b>'+safe(v.close)+'</b></div><div class="metric"><span class="k">PE-TTM</span><b>'+safe(v.pe_ttm)+'</b></div><div class="metric"><span class="k">PE分位</span><b>'+safe(v.pe_percentile_250d==null?'—':(Number(v.pe_percentile_250d)*100).toFixed(1)+'%')+'</b></div><div class="metric"><span class="k">20日收益</span><b>'+safe(v.r20_pct)+'%</b></div><div class="metric"><span class="k">行业</span><b>'+safe((d.industry_state||{}).industry||'样本外')+'</b></div><div class="metric"><span class="k">市场预期</span><b>未知</b></div></div>'+
    '<h3 style="margin-top:14px">机会触发条件</h3>'+list(d.trigger_conditions)+
    '<h3 style="margin-top:14px">事实与证据等级</h3><div class="evidence-grid">'+oppEvidence(d.key_facts)+oppEvidence(d.supporting_evidence)+'</div>'+
    '<h3 style="margin-top:14px">六类驱动因素</h3><div class="evidence-grid">'+(factors||'<div class="panel-caption">暂无014驱动因素记录</div>')+'</div>'+
    '<h3 style="margin-top:14px">因果传导与价格判断</h3>'+list(d.causal_chain)+'<p class="panel-caption">'+safe(d.price_verdict||'价格判断待补充')+'</p>'+
    '<h3 style="margin-top:14px">反面证据与风险</h3><div class="evidence-grid">'+oppEvidence(d.counter_evidence)+oppEvidence(d.risks)+'</div>'+
    '<h3 style="margin-top:14px">成立 / 失效 / 跟踪</h3><div class="grid"><div class="card"><div class="k">成立条件</div>'+list(d.setup_conditions)+'</div><div class="card"><div class="k">失效条件</div>'+list(d.invalidation_conditions)+'</div><div class="card"><div class="k">后续跟踪</div>'+list(d.tracking_indicators)+'</div></div>'+
    '<h3 style="margin-top:14px">经营状态与数据资格</h3><details><summary>财务指标与限制</summary><pre>'+safe(JSON.stringify({financial_state:f,data_quality:q,versions:d.versions,signal:d.signal_record},null,2))+'</pre></details>'+
    '<h3 style="margin-top:14px">机会状态历史</h3><div class="tablebox"><table><thead><tr><th>时间</th><th>变化</th><th>依据</th><th>来源</th></tr></thead><tbody>'+(hist.map(x=>'<tr><td>'+safe(x.changed_at)+'</td><td>'+safe(x.from_label||x.from_status||'—')+' → '+safe(x.to_label)+'</td><td>'+safe(x.reason)+'</td><td>'+safe(x.source)+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">暂无状态变化</td></tr>')+'</tbody></table></div>'+
    '<div class="toolbar" style="margin-top:12px"><select id="oppNewStatus"><option value="researching">深入研究</option><option value="watching">观察等待</option><option value="confirmed">确认</option><option value="invalidated">失效</option><option value="expired">到期</option></select><input id="oppStatusReason" placeholder="状态变更依据"><button id="oppStatusApply">更新状态</button></div><div id="oppStatusHint" class="k"></div>'+
    '<div class="top" style="margin-top:16px"><b>个股深度验证报告（020）</b><button id="deepGenerate">生成 / 打开深度研究</button></div><div id="deepHint" class="k">报告按机会的数据截止日生成；只使用现有真实数据，缺失项明确标记。</div><div id="deepReport" class="card" style="margin-top:10px"><div class="empty">尚未加载深度研究报告。</div></div>';
   document.getElementById('deepGenerate')?.addEventListener('click',()=>openDeepResearch(id));
   document.getElementById('oppStatusApply')?.addEventListener('click',async()=>{
    const hint=document.getElementById('oppStatusHint');
    let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
    const post=token=>fetch(API_BASE+'/api/opportunities/status',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:JSON.stringify({opportunity_id:id,status:document.getElementById('oppNewStatus').value,reason:document.getElementById('oppStatusReason').value||'人工更新'})});
    try{let r=await post(secret);if(r.status===401){secret=prompt('请输入后端授权码');if(!secret)return;sessionStorage.setItem('aShareScanButtonSecret',secret);r=await post(secret);}const d=await r.json();if(!r.ok)throw new Error(d.detail||'请求失败');hint.textContent='状态已更新为 '+d.to_label;openOpportunityDetail(id);loadOpportunityList();}catch(e){hint.textContent='更新失败：'+e.message;}
   });
  }catch(e){host.innerHTML='<div class="empty">机会详情读取失败：'+safe(e.message)+'</div>';}
 }
 // ---- DEV_TASK_020: deep validation report ----
 function deepEvidence(items){
  if(!items||!items.length)return '<div class="panel-caption">暂无</div>';
  return items.map(x=>'<div class="evidence-row"><div class="evidence-row-head"><span class="evidence-state '+safe(OPP_GRADE_CLASS[x.grade]||'')+'">'+safe(x.grade||'FACT')+'</span></div><div class="evidence-row-detail">'+safe(x.text||'')+'</div>'+(x.trace?'<div class="evidence-source">来源：'+safe(x.source||'')+' · 追溯：'+safe(typeof x.trace==='string'?x.trace:JSON.stringify(x.trace))+'</div>':'')+(x.reason?'<div class="evidence-source">限制：'+safe(x.reason)+'</div>':'')+'</div>').join('');
 }
 function deepFinTable(fin){
  const items=fin.items||[];
  if(fin.status!=='ok'||!items.length)return '<p class="panel-caption">数据不足：'+safe((fin.missing||[]).join('；')||'无标准化财务数据')+'</p>';
  return '<div class="tablebox"><table><thead><tr><th>指标</th><th>数值</th><th>状态</th><th>报告期 / 追溯</th></tr></thead><tbody>'+items.map(x=>'<tr><td>'+safe(x.name)+'</td><td>'+safe(x.display)+'</td><td>'+safe(x.status)+'</td><td>'+safe(x.period||'—')+' · '+safe(x.trace||'')+'</td></tr>').join('')+'</tbody></table></div>';
 }
 function renderDeepReport(d){
  const host=document.getElementById('deepReport');if(!host)return;
  const b=d.basic_info||{},c=d.conclusion||{},fin=d.financial_analysis||{},val=d.valuation_analysis||{},ind=d.industry_analysis||{},funds=d.funds_and_market||{},ev=d.evidence||{},hist=d.history||[];
  const snap=val.snapshot||{},space=val.valuation_space||{},perf=val.price_performance||{};
  const focus=(d.strategy_focus||[]).map(x=>'<div class="evidence-row"><div class="evidence-row-head"><b>'+safe(x.item)+'</b><span class="evidence-state '+safe(OPP_GRADE_CLASS[x.grade]||'')+'">'+safe(x.grade)+'</span></div><div class="evidence-row-detail">'+safe(x.finding)+'</div></div>').join('');
  const histRows=hist.map(x=>'<tr><td>'+safe(x.created_at)+'</td><td>'+safe(x.data_cutoff)+'</td><td>'+safe(x.conclusion_label)+'</td><td>'+safe(x.model_version)+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">暂无历史版本</td></tr>';
  host.innerHTML='<div class="top"><div><b>'+safe(b.stock_name||'')+'（'+safe(b.plain_code||b.code||'')+'） · 深度验证报告</b><div class="panel-caption">来源策略 '+safe(b.strategy_label||b.source_strategy)+' · 发现日 '+safe(b.discovery_date)+' · 数据截止 '+safe(b.data_cutoff)+' · 分析日 '+safe(b.analysis_date)+'</div></div><span class="pill">'+safe(c.label||'结论未知')+'</span></div>'+
   '<p class="panel-caption">结论依据：'+safe((c.basis||[]).join('；')||'未记录')+'</p>'+
   '<h3 style="margin-top:12px">经营与财务分析</h3>'+deepFinTable(fin)+'<p class="panel-caption">首次披露版本不可还原，财务数据仅用于当前研究，不可严格回测。</p>'+
   '<h3 style="margin-top:12px">估值与价格分析</h3><div class="metrics"><div class="metric"><span class="k">现价</span><b>'+safe(snap.close)+'</b></div><div class="metric"><span class="k">PE-TTM</span><b>'+safe(snap.pe_ttm)+'</b></div><div class="metric"><span class="k">PB</span><b>'+safe(snap.pb_mrq)+'</b></div><div class="metric"><span class="k">PS</span><b>'+safe(snap.ps_ttm)+'</b></div><div class="metric"><span class="k">PE分位</span><b>'+safe(snap.pe_percentile_250d==null?'—':(Number(snap.pe_percentile_250d)*100).toFixed(1)+'%')+'</b></div><div class="metric"><span class="k">20日收益</span><b>'+safe(perf.r20_pct)+'%</b></div></div><p class="panel-caption">估值空间：'+safe(space.status==='available'?space.value_pct+'% · '+space.text:(space.reason||'无'))+'</p><p class="panel-caption">市场预期：'+safe((val.market_expectation||{}).status||'unknown')+' — 无可靠一致预期数据。</p>'+
   '<h3 style="margin-top:12px">行业分析</h3>'+(ind.status==='ok'?'<p class="panel-caption">'+safe(JSON.stringify(ind.classification||{}))+'</p><div class="grid"><div class="card"><div class="k">行业市场表现</div><pre>'+safe(JSON.stringify(ind.market_performance||{},null,2))+'</pre></div><div class="card"><div class="k">行业经营证据</div><pre>'+safe(JSON.stringify(ind.operating_landscape||{},null,2))+'</pre></div></div><p class="panel-caption">'+safe(ind.boundary||'')+'</p>':'<p class="panel-caption">数据不足：'+safe((ind.missing||[]).join('；')||'行业样本外')+'</p>')+
   '<h3 style="margin-top:12px">资金与市场环境</h3><div class="metrics"><div class="metric"><span class="k">5日均额</span><b>'+safe(funds.amount_avg5_yuan)+'</b></div><div class="metric"><span class="k">20日均额</span><b>'+safe(funds.amount_avg20_yuan)+'</b></div><div class="metric"><span class="k">换手率</span><b>'+safe(funds.turnover_rate)+'</b></div><div class="metric"><span class="k">市场环境</span><b>'+safe((funds.market_environment||{}).market_analysis_date||(funds.market_environment||{}).status||'—')+'</b></div></div><p class="panel-caption">'+safe(funds.proxy_warning||'无真实机构持仓数据')+'</p>'+
   '<h3 style="margin-top:12px">策略分析重点</h3>'+(focus||'<div class="panel-caption">暂无</div>')+
   '<h3 style="margin-top:12px">支持证据</h3><div class="evidence-grid">'+deepEvidence(ev.supporting)+'</div>'+
   '<h3 style="margin-top:12px">反面证据与风险</h3><div class="evidence-grid">'+deepEvidence(ev.counter)+deepEvidence(ev.risks)+'</div>'+
   '<h3 style="margin-top:12px">待验证假设</h3><div class="evidence-grid">'+deepEvidence(ev.hypotheses)+'</div>'+
   '<h3 style="margin-top:12px">数据缺失与资格</h3><ul class="panel-caption">'+(d.missing_data||[]).map(x=>'<li>'+safe(x)+'</li>').join('')+'</ul>'+
   '<h3 style="margin-top:12px">报告历史版本</h3><div class="tablebox"><table><thead><tr><th>研究时间</th><th>数据截止</th><th>结论</th><th>模型版本</th></tr></thead><tbody>'+histRows+'</tbody></table></div>';
 }
 async function openDeepResearch(id){
  const host=document.getElementById('deepReport'),hint=document.getElementById('deepHint');if(!host||!id)return;
  host.innerHTML='<div class="empty">正在读取深度研究报告…</div>';
  try{
   let r=await fetch(API_BASE+'/api/deep-validation/latest/'+encodeURIComponent(id)+'?t='+Date.now(),{cache:'no-store'});
   if(r.status===404){
    hint.textContent='尚无报告，正在用真实数据生成…';
    let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
    const post=token=>fetch(API_BASE+'/api/deep-validation/generate',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:JSON.stringify({opportunity_id:id})});
    r=await post(secret);
    if(r.status===401){secret=prompt('请输入后端授权码');if(!secret){hint.textContent='生成已取消';return;}sessionStorage.setItem('aShareScanButtonSecret',secret);r=await post(secret);}
   }
   const d=await r.json().catch(()=>({}));
   if(!r.ok)throw new Error(d.detail||('HTTP '+r.status));
   renderDeepReport(d);
   hint.textContent='报告数据截止 '+((d.basic_info||{}).data_cutoff||'—')+'；生成于 '+((d.persistence||{}).status||'已加载');
  }catch(e){host.innerHTML='<div class="empty">深度研究报告加载失败：'+safe(e.message)+'</div>';}
 }
 ['oppStrategy','oppStatus','oppDate'].forEach(id=>document.getElementById(id)?.addEventListener('change',loadOpportunityList));
 document.getElementById('oppRefresh')?.addEventListener('click',()=>{loadOpportunitySummary();loadOpportunityList();});
 document.getElementById('oppScan')?.addEventListener('click',async()=>{
  const hint=document.getElementById('oppScanHint');if(!hint)return;
  let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
  const post=token=>fetch(API_BASE+'/api/opportunities/scan',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:'{}'});
  hint.textContent='正在提交四策略扫描…';
  try{let r=await post(secret);if(r.status===401){secret=prompt('请输入后端授权码');if(!secret){hint.textContent='扫描已取消';return;}sessionStorage.setItem('aShareScanButtonSecret',secret);r=await post(secret);}const d=await r.json();if(!r.ok)throw new Error(d.detail||'请求失败');hint.textContent=d.already_running?'已有扫描运行中':'已提交，扫描将按统一数据截止日执行并写入真实结果';}catch(e){hint.textContent='扫描启动失败：'+e.message;}
 });
 loadOpportunitySummary();loadOpportunityList();
// ---- DEV_TASK_021: opportunity tracking workbench ----
const TRACK_LABEL={detected:'新发现',candidate:'候选机会',researching:'研究中',watching:'继续观察',confirmed:'机会成立',invalidated:'机会失效',expired:'已归档'};
const trackSet=(id,v)=>{const el=document.getElementById(id);if(el)el.textContent=v;};
function trackValue(v){return v===null||v===undefined||v===''?'—':(typeof v==='object'?JSON.stringify(v):String(v));}
function trackPct(v){return v===null||v===undefined?'—':(Number(v)*100).toFixed(1)+'%';}
function trackListRows(items){
 if(!items||!items.length)return '<tr><td colspan="9" class="empty">当前没有符合筛选条件的机会；不为凑数降低标准。</td></tr>';
 const ADM={eligible_020:'符合 020 准入',pending:'待验证',not_admitted:'不符合准入',excluded:'已排除'};
 return items.map(x=>{
  const isSub=x.source_type==='026_candidate'||String(x.opportunity_id||'').startsWith('sub-');
  const src=isSub?((x.source_badge||'026 研究对象')+' · '+(ADM[x.admission]||'准入待确认')):(x.source_type_label||'019 策略机会');
  const status=isSub&&x.status==='candidate'&&x.admission!=='eligible_020'?'未准入研究对象':(isSub&&x.status==='watching'?'研究对象 · 继续观察':(x.status_label||TRACK_LABEL[x.status]||x.status));
  return '<tr data-trackid="'+safe(x.opportunity_id||'')+'" style="cursor:pointer"><td><b>'+safe(x.stock_name||'—')+'</b><div class="panel-caption">'+safe(x.plain_code||x.code)+(isSub?' · '+safe(x.opportunity_id):'')+'</div></td>'+
   '<td>'+safe(x.strategy_label||x.strategy||'025 行业发现 / 026 候选验证')+'<div class="panel-caption">'+safe(src)+'</div></td>'+
   '<td>'+safe(x.discovery_date||'—')+'</td><td>'+safe(status)+'</td><td>'+safe(x.priority_tier||'—')+' / '+safe(x.evidence_completeness||'—')+'</td>'+
   '<td>'+safe(x.latest_conclusion||'尚无报告')+'</td><td>'+safe(x.latest_research_date||'—')+'</td><td>'+safe((x.latest_change||'—').slice(0,70))+'</td>'+
   '<td>'+(x.pending_change_count?'<span class="pill">'+x.pending_change_count+' 项待复核</span>':(x.needs_deep_research?'<span class="panel-caption">待研究</span>':'—'))+'</td></tr>';
 }).join('');
}
function renderTrackList(items){
 const host=document.getElementById('trackList');if(!host)return;
 host.innerHTML='<table><thead><tr><th>股票</th><th>策略</th><th>发现日</th><th>状态</th><th>等级/证据</th><th>最新研究结论</th><th>研究日</th><th>最近变化</th><th>待办</th></tr></thead><tbody>'+trackListRows(items)+'</tbody></table>';
 host.querySelectorAll('tr[data-trackid]').forEach(row=>row.addEventListener('click',()=>openTrackDetail(row.dataset.trackid)));
}
async function loadTrackOverview(){
 try{
  const r=await fetch(API_BASE+'/api/tracking/overview?t='+Date.now(),{cache:'no-store'});const d=await r.json().catch(()=>({}));
  if(!r.ok||d.status!=='ok'){trackSet('trackStatus',d.detail||d.reason||'跟踪数据不可用');return;}
  trackSet('trackStatus','已连接正式库 · 数据截止 '+trackValue(d.data_cutoff));
  trackSet('trackTotal',d.total);trackSet('trackCutoff','扫描日 '+trackValue(d.scan_date)+' · 退市覆盖不足');
  trackSet('trackNoReport',d.needs_deep_research);trackSet('trackPendingChanges',d.pending_changes);trackSet('trackArchived',d.archived);
  const recent=(d.recent_changes||[]).map(x=>'<div class="evidence-row"><div class="evidence-row-head"><b>'+safe(x.change_type)+'</b><span class="panel-caption">'+safe(x.data_date)+'</span></div><div class="evidence-row-detail">'+safe(x.impact)+'</div></div>').join('');
  const host=document.getElementById('trackRecent');if(host)host.innerHTML=recent||'<div class="panel-caption">当前没有需要复核的变化提示。</div>';
 }catch(e){trackSet('trackStatus','跟踪概况读取失败：'+e.message);}
}
async function loadTrackList(){
  const p=new URLSearchParams({limit:'300'});
 const s=document.getElementById('trackStrategy')?.value||'';if(s)p.set('strategy',s);
 const st=document.getElementById('trackStatusFilter')?.value||'';if(st)p.set('status',st);
 const tier=document.getElementById('trackTier')?.value||'';if(tier)p.set('tier',tier);
 const q=document.getElementById('trackQuery')?.value||'';if(q)p.set('query',q);
 if(document.getElementById('trackArchivedCheck')?.checked)p.set('include_archived','true');
 try{
  const r=await fetch(API_BASE+'/api/tracking/list?'+p.toString()+'&t='+Date.now(),{cache:'no-store'});const d=await r.json().catch(()=>({}));
  if(!r.ok||d.status!=='ok'){renderTrackList([]);return;}
  renderTrackList(d.items||[]);
 }catch(e){renderTrackList([]);}
}
async function loadTrackPending(){
 const host=document.getElementById('trackPending');if(!host)return;
 try{
  const r=await fetch(API_BASE+'/api/tracking/pending?t='+Date.now(),{cache:'no-store'});const d=await r.json().catch(()=>({}));
  const items=d.items||[];
  host.innerHTML='<table><thead><tr><th>股票</th><th>策略</th><th>原因</th></tr></thead><tbody>'+(items.map(x=>'<tr><td>'+safe(x.stock_name||x.plain_code)+'</td><td>'+safe(x.strategy_label||x.strategy)+'</td><td>'+(x.needs_deep_research?'待生成020深度研究报告':'')+(x.pending_change_count?' '+x.pending_change_count+' 项变化待复核':'')+'</td></tr>').join('')||'<tr><td colspan="3" class="empty">暂无待处理事项</td></tr>')+'</tbody></table>';
 }catch(e){host.innerHTML='<div class="empty">待办读取失败：'+safe(e.message)+'</div>';}
}
async function loadTrackArchive(){
 const host=document.getElementById('trackArchive');if(!host)return;
 try{
  const r=await fetch(API_BASE+'/api/tracking/archive?t='+Date.now(),{cache:'no-store'});const d=await r.json().catch(()=>({}));
  const items=d.items||[];
  host.innerHTML='<table><thead><tr><th>股票</th><th>策略</th><th>状态</th><th>最新结论</th></tr></thead><tbody>'+(items.map(x=>'<tr data-trackid="'+safe(x.opportunity_id||'')+'" style="cursor:pointer"><td>'+safe(x.stock_name||x.plain_code)+'</td><td>'+safe(x.strategy_label||x.strategy)+'</td><td>'+safe(TRACK_LABEL[x.status]||x.status)+'</td><td>'+safe((x.latest_report||{}).conclusion_label||'—')+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">暂无失效或归档机会</td></tr>')+'</tbody></table>';
  host.querySelectorAll('tr[data-trackid]').forEach(row=>row.addEventListener('click',()=>openTrackDetail(row.dataset.trackid)));
 }catch(e){host.innerHTML='<div class="empty">档案读取失败：'+safe(e.message)+'</div>';}
}
async function openTrackDetail(id){
 const host=document.getElementById('trackDetail');if(!host||!id)return;
 host.innerHTML='<div class="empty">正在读取完整研究档案…</div>';
 try{
  const r=await fetch(API_BASE+'/api/tracking/detail/'+encodeURIComponent(id)+'?t='+Date.now(),{cache:'no-store'});const d=await r.json().catch(()=>({}));
  if(!r.ok)throw new Error(d.detail||('HTTP '+r.status));
  const b=d.basic_info||{},o=d.original_discovery||{},snap=d.latest_snapshot||{},m=snap.market||{},f=snap.financial||{},ind=snap.industry||{};
  const list=(arr,key)=>'<ul class="panel-caption">'+(arr||[]).map(x=>'<li>'+safe(key?x[key]:x)+'</li>').join('')+'</ul>';
  const reports=(d.reports||[]).map(x=>'<div class="evidence-row"><div class="evidence-row-head"><b>'+safe(x.conclusion_label)+'</b><span class="panel-caption">'+safe(x.research_date)+' · 截止 '+safe(x.data_cutoff)+'</span></div><div class="evidence-row-detail">'+safe(x.model_version)+' · <button data-reportid="'+safe(x.report_id)+'" class="track-report-btn">查看报告</button></div></div>').join('')||'<div class="panel-caption">尚无020研究报告</div>';
  const changes=(d.changes||[]).map(x=>'<div class="evidence-row"><div class="evidence-row-head"><b>'+safe(x.change_type)+'</b><span class="panel-caption">'+safe(x.data_date)+'</span></div><div class="evidence-row-detail">'+safe(x.impact)+'</div><div class="evidence-source">'+safe(x.conclusion_note)+'</div></div>').join('')||'<div class="panel-caption">暂无变化提示</div>';
  const hist=(d.status_history||[]).map(x=>'<tr><td>'+safe(x.changed_at)+'</td><td>'+safe(x.from_label||x.from_status||'—')+' → '+safe(x.to_label||x.to_status)+'</td><td>'+safe(x.reason)+'</td><td>'+safe(x.source)+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">暂无状态变化</td></tr>';
  const finRows=Object.entries(f.items||{}).map(([k,v])=>'<tr><td>'+safe(k)+'</td><td>'+trackValue(v.value)+' '+safe(v.unit||'')+'</td><td>'+safe(v.period_end)+'</td><td>'+(v.backtest_eligible?'可回测':'不可严格回测')+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">财务数据不足</td></tr>';
  const missing=(snap.missing||[]).length?'<p class="panel-caption">缺失：'+safe((snap.missing||[]).join('；'))+'</p>':'';
  const rp=d.research_priority||{},cur=rp.current||{},rev=cur.evidence||{};
  const pqHist=(rp.history||[]).map(x=>'<tr><td>'+safe(x.created_at)+'</td><td>'+safe(x.queue_from_label||'—')+' → '+safe(x.queue_label)+'</td><td>'+safe(x.source==='manual'?'人工':'规则')+'</td><td>'+safe(x.change_reason)+'</td></tr>').join('')||'<tr><td colspan="4" class="empty">暂无队列调整记录</td></tr>';
  const pqOpts=Object.keys(PQ_LABEL).map(q=>'<option value="'+q+'"'+(q===cur.queue?' selected':'')+'>'+PQ_LABEL[q]+'</option>').join('');
  const isSub=String(id).startsWith('sub-');
  const identity=isSub?'<div class="panel-caption">非 019 正式机会 · 研究对象 '+safe(id)+(d.status_history?.[0]?.reason?' · '+safe(d.status_history[0].reason):'')+'</div>':'';
  const pqBlock='<h3 style="margin-top:14px">研究优先级（独立于机会状态）</h3>'+
   '<div class="metrics"><div class="metric"><span class="k">当前队列</span><b>'+safe(cur.queue_label||'未分类')+'</b></div><div class="metric"><span class="k">分类来源</span><b>'+safe(cur.source==='manual'?'人工保留':(cur.source==='rule'?'规则分类':'—'))+'</b></div><div class="metric"><span class="k">证据截止</span><b>'+safe(cur.as_of||'—')+'</b></div><div class="metric"><span class="k">020结论</span><b>'+safe(cur.report_conclusion_label||'尚无报告')+'</b></div></div>'+
   '<p class="panel-caption">分类理由：'+safe((cur.reasons||[]).join('；')||'—')+'</p>'+
   '<p class="panel-caption">关键证据：'+safe((rev.facts||[]).slice(0,3).map(x=>x.text).join('；')||'—')+'</p>'+
   '<p class="panel-caption">关键缺失：'+safe((rev.gaps||[]).slice(0,3).join('；')||'—')+'</p>'+
   '<p class="panel-caption">待处理事项：'+safe((cur.todo||[]).slice(0,3).join('；')||'—')+'</p>'+
   '<div class="tablebox"><table><thead><tr><th>时间</th><th>队列变化</th><th>来源</th><th>原因</th></tr></thead><tbody>'+pqHist+'</tbody></table></div>'+
   '<div class="toolbar" style="margin-top:12px"><select id="trackNewQueue">'+pqOpts+'</select><input id="trackQueueReason" placeholder="人工调整研究队列的原因"><button id="trackQueueApply">调整队列</button></div><div id="trackQueueHint" class="k"></div>';
  host.innerHTML='<div class="top"><div><b>'+safe(b.stock_name)+'（'+safe(b.plain_code||b.code)+'） · '+safe(b.strategy_label||b.strategy)+'</b><div class="panel-caption">发现日 '+safe(b.discovery_date||'—')+' · 数据截止 '+safe(b.data_cutoff)+' · 状态 '+safe(b.status_label)+'</div>'+identity+'</div><span class="pill">'+(isSub?'研究对象':(d.needs_recheck?'待复核':'已跟踪'))+'</span></div>'+
   '<div class="metrics"><div class="metric"><span class="k">现价</span><b>'+trackValue(m.close)+'</b></div><div class="metric"><span class="k">20日</span><b>'+trackValue(m.r20==null?'—':(m.r20*100).toFixed(1)+'%')+'</b></div><div class="metric"><span class="k">PE</span><b>'+trackValue(m.pe_ttm)+'</b></div><div class="metric"><span class="k">PE分位</span><b>'+trackPct(m.pe_percentile_250d)+'</b></div><div class="metric"><span class="k">行业</span><b>'+safe(ind.industry_name||'样本外')+'</b></div><div class="metric"><span class="k">行情日期</span><b>'+safe(m.trade_date||'—')+'</b></div></div>'+
   pqBlock+
   '<h3 style="margin-top:14px">首次发现理由（原始记录）</h3>'+list(o.trigger_conditions)+'<div class="evidence-grid">'+oppEvidence(o.key_facts)+'</div>'+
   '<h3 style="margin-top:14px">最新指标快照</h3><div class="tablebox"><table><thead><tr><th>财务指标</th><th>数值</th><th>报告期</th><th>回测资格</th></tr></thead><tbody>'+finRows+'</tbody></table></div>'+missing+
   '<h3 style="margin-top:14px">深度研究报告历史</h3>'+reports+'<div id="trackDeepReport" class="card" style="margin-top:10px"><div class="empty">点击“查看报告”显示完整内容。</div></div>'+
   '<h3 style="margin-top:14px">关键变化提示</h3>'+changes+
   '<h3 style="margin-top:14px">机会状态历史</h3><div class="tablebox"><table><thead><tr><th>时间</th><th>变化</th><th>依据</th><th>来源</th></tr></thead><tbody>'+hist+'</tbody></table></div>'+
   '<div class="toolbar" style="margin-top:12px"><select id="trackNewStatus"><option value="researching">研究中</option><option value="watching">继续观察</option><option value="confirmed">机会成立</option><option value="invalidated">机会失效</option><option value="expired">已归档</option></select><input id="trackReason" placeholder="状态变更依据"><button id="trackStatusApply">更新状态</button><button id="trackGenerate">生成深度研究</button></div><div id="trackHint2" class="k"></div>';
  host.querySelectorAll('.track-report-btn').forEach(btn=>btn.addEventListener('click',async()=>{
   const box=document.getElementById('trackDeepReport');if(!box)return;box.innerHTML='<div class="empty">正在读取报告…</div>';
   try{const rr=await fetch(API_BASE+'/api/deep-validation/report/'+encodeURIComponent(btn.dataset.reportid)+'?t='+Date.now(),{cache:'no-store'});const dd=await rr.json().catch(()=>({}));if(!rr.ok)throw new Error(dd.detail||'HTTP '+rr.status);const tmp=document.createElement('div');tmp.id='deepReport';box.appendChild(tmp);renderDeepReport(dd);}catch(e){box.innerHTML='<div class="empty">报告读取失败：'+safe(e.message)+'</div>';}
  }));
  document.getElementById('trackGenerate')?.addEventListener('click',async()=>{
   const hint=document.getElementById('trackHint2');if(!hint)return;hint.textContent='正在生成020深度研究报告…';
   let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
   const post=token=>fetch(API_BASE+'/api/deep-validation/generate',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:JSON.stringify({opportunity_id:id})});
   try{let rr=await post(secret);if(rr.status===401){secret=prompt('请输入后端授权码');if(!secret)return;sessionStorage.setItem('aShareScanButtonSecret',secret);rr=await post(secret);}const dd=await rr.json().catch(()=>({}));if(!rr.ok)throw new Error(dd.detail||'生成失败');hint.textContent='报告已生成：'+((dd.persistence||{}).status||'已保存');openTrackDetail(id);loadTrackOverview();loadTrackList();loadTrackPending();}catch(e){hint.textContent='生成失败：'+e.message;}
  });
  document.getElementById('trackStatusApply')?.addEventListener('click',async()=>{
   const hint=document.getElementById('trackHint2');if(!hint)return;
   let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
   const post=token=>fetch(API_BASE+'/api/tracking/status',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:JSON.stringify({opportunity_id:id,status:document.getElementById('trackNewStatus').value,reason:document.getElementById('trackReason').value||'人工更新'})});
   try{let rr=await post(secret);if(rr.status===401){secret=prompt('请输入后端授权码');if(!secret)return;sessionStorage.setItem('aShareScanButtonSecret',secret);rr=await post(secret);}const dd=await rr.json().catch(()=>({}));if(!rr.ok)throw new Error(dd.detail||'请求失败');hint.textContent='状态已更新为 '+dd.to_label;openTrackDetail(id);loadTrackOverview();loadTrackList();loadTrackArchive();}catch(e){hint.textContent='更新失败：'+e.message;}
  });
  document.getElementById('trackQueueApply')?.addEventListener('click',async()=>{
   const hint=document.getElementById('trackQueueHint');if(!hint)return;
   const reason=document.getElementById('trackQueueReason')?.value||'';
   if(!reason.trim()){hint.textContent='请填写人工调整原因';return;}
   let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
   const post=token=>fetch(API_BASE+'/api/tracking/priority/adjust',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:JSON.stringify({opportunity_id:id,queue:document.getElementById('trackNewQueue').value,reason:reason})});
   hint.textContent='正在保存人工调整…';
   try{let rr=await post(secret);if(rr.status===401){secret=prompt('请输入后端授权码');if(!secret){hint.textContent='已取消';return;}sessionStorage.setItem('aShareScanButtonSecret',secret);rr=await post(secret);}const dd=await rr.json().catch(()=>({}));if(!rr.ok)throw new Error(dd.detail||'请求失败');hint.textContent='队列已人工调整为 '+dd.to_label+'；后续规则刷新将保留该调整';openTrackDetail(id);loadPriorityOverview();loadPriorityList();}catch(e){hint.textContent='调整失败：'+e.message;}
  });
 }catch(e){host.innerHTML='<div class="empty">研究档案读取失败：'+safe(e.message)+'</div>';}
}
async function refreshTrackSnapshots(){
 const hint=document.getElementById('trackHint');if(!hint)return;
 let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
 const post=token=>fetch(API_BASE+'/api/tracking/refresh',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:'{}'});
 hint.textContent='正在更新跟踪快照并识别变化…';
 try{let r=await post(secret);if(r.status===401){secret=prompt('请输入后端授权码');if(!secret){hint.textContent='已取消';return;}sessionStorage.setItem('aShareScanButtonSecret',secret);r=await post(secret);}const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||'请求失败');hint.textContent='更新完成：'+d.opportunities+' 个机会，新增快照 '+d.snapshots_created+'，新增变化提示 '+d.change_events_created;loadTrackOverview();loadTrackList();loadTrackPending();}catch(e){hint.textContent='更新失败：'+e.message;}
}
['trackStrategy','trackStatusFilter','trackTier','trackQuery','trackArchivedCheck'].forEach(id=>document.getElementById(id)?.addEventListener(id==='trackQuery'?'input':'change',loadTrackList));
document.getElementById('trackRefresh')?.addEventListener('click',()=>{loadTrackOverview();loadTrackList();loadTrackPending();loadTrackArchive();});
document.getElementById('trackSnapshot')?.addEventListener('click',refreshTrackSnapshots);
document.getElementById('trackPendingRefresh')?.addEventListener('click',loadTrackPending);
document.getElementById('trackArchiveRefresh')?.addEventListener('click',loadTrackArchive);
loadTrackOverview();loadTrackList();loadTrackPending();loadTrackArchive();

// ---- DEV_TASK_021-A: research priority queues ----
const PQ_LABEL={priority:'优先研究',watch:'观察储备',parked:'暂不研究'};
function pqTexts(arr,limit){return ((arr||[]).slice(0,limit||2)).map(x=>typeof x==='string'?x:(x.text||x.impact||'')).filter(Boolean).join('<br>')||'—';}
function pqEvidence(ev,withGaps){
 const facts=pqTexts((ev&&ev.facts||[]).map(x=>x.text),2);
 if(!withGaps)return facts;
 const gaps=pqTexts(ev&&ev.gaps,2);
 return facts+(gaps!=='—'?'<div class="panel-caption">缺：'+gaps+'</div>':'');
}
function pqRows(items){
 if(!items||!items.length)return '<tr><td colspan="6" class="empty">当前筛选下没有记录；不为凑数降低研究标准。</td></tr>';
 return items.map(x=>{
  const name='<b>'+safe(x.stock_name||'—')+'</b><div class="panel-caption">'+safe(x.plain_code||x.code)+'</div>';
  const strat=safe(x.strategy_label||x.strategy);
  const dbtn='<button class="pq-detail" data-trackid="'+safe(x.opportunity_id)+'">详情</button>';
  if(x.queue==='priority')return '<tr><td>'+name+'</td><td>'+strat+'</td><td>'+pqTexts(x.reasons,3)+'</td><td>'+safe(x.report_conclusion_label||'尚无报告')+'</td><td>'+pqEvidence(x.evidence,true)+'</td><td>'+pqTexts(x.todo,3)+'<br>'+dbtn+'</td></tr>';
  if(x.queue==='watch')return '<tr><td>'+name+'</td><td>'+strat+'</td><td>'+pqEvidence(x.evidence,false)+'</td><td>'+pqTexts((x.evidence&&x.evidence.gaps)||[],2)+'</td><td>'+pqTexts(x.upgrade_conditions,3)+'</td><td>'+dbtn+'</td></tr>';
  return '<tr><td>'+name+'</td><td>'+strat+'</td><td>'+pqTexts(x.reasons,3)+'</td><td><button class="pq-archive" data-archiveid="'+safe(x.opportunity_id)+'">查看历史档案</button></td><td>'+safe(x.lifecycle_status_label||'—')+'</td><td>'+dbtn+'</td></tr>';
 }).join('');
}
function renderPriority(items){
 const by={priority:[],watch:[],parked:[]};
 (items||[]).forEach(x=>{if(by[x.queue])by[x.queue].push(x);});
 const heads={
  priority:'<tr><th>股票</th><th>策略</th><th>进入优先研究原因</th><th>020结论</th><th>关键证据 / 缺失项</th><th>待办</th></tr>',
  watch:'<tr><th>股票</th><th>策略</th><th>当前已有证据</th><th>还缺关键证据</th><th>升级为优先的条件</th><th>操作</th></tr>',
  parked:'<tr><th>股票</th><th>策略</th><th>暂不研究原因</th><th>历史档案</th><th>机会状态</th><th>操作</th></tr>'
 };
 Object.keys(by).forEach(q=>{
  const host=document.getElementById('pq'+q.charAt(0).toUpperCase()+q.slice(1));
  if(host)host.innerHTML='<table><thead>'+heads[q]+'</thead><tbody>'+pqRows(by[q])+'</tbody></table>';
 });
 document.querySelectorAll('.pq-detail').forEach(b=>b.addEventListener('click',()=>openTrackDetail(b.dataset.trackid)));
 document.querySelectorAll('.pq-archive').forEach(b=>b.addEventListener('click',()=>{
  openTrackDetail(b.dataset.archiveid);
  const a=document.getElementById('trackArchive');if(a)a.scrollIntoView({behavior:'smooth',block:'center'});
 }));
}
async function loadPriorityOverview(){
 const el=document.getElementById('pqStatus');if(!el)return;
 try{
  const r=await fetch(API_BASE+'/api/tracking/priority/overview?t='+Date.now(),{cache:'no-store'});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||d.status!=='ok'){el.textContent=d.detail||'分类概况不可用';return;}
  const c=d.counts||{};
  trackSet('pqCountPriority',c.priority||0);trackSet('pqCountWatch',c.watch||0);trackSet('pqCountParked',c.parked||0);
  el.textContent='已分类 '+Object.values(c).reduce((a,b)=>a+b,0)+' 只 · 人工保留 '+(d.manual_assignments||0)+' 只';
 }catch(e){el.textContent='分类概况读取失败：'+e.message;}
}
async function loadPriorityList(){
  const p=new URLSearchParams({limit:'300'});
 const s=document.getElementById('pqStrategy')?.value||'';if(s)p.set('strategy',s);
 const q=document.getElementById('pqQueue')?.value||'';if(q)p.set('queue',q);
 const query=document.getElementById('pqQuery')?.value||'';if(query)p.set('query',query);
 try{
  const r=await fetch(API_BASE+'/api/tracking/priority/list?'+p.toString()+'&t='+Date.now(),{cache:'no-store'});
  const d=await r.json().catch(()=>({}));
  if(!r.ok||d.status!=='ok'){renderPriority([]);return;}
  renderPriority(d.items||[]);
  document.querySelectorAll('[data-pqview]').forEach(v=>v.style.display=(!q||v.dataset.pqview===q)?'':'none');
 }catch(e){renderPriority([]);}
}
async function refreshPriorityRules(){
 const hint=document.getElementById('pqStatus');if(!hint)return;
 let secret=sessionStorage.getItem('aShareScanButtonSecret')||'';
 const post=token=>fetch(API_BASE+'/api/tracking/priority/refresh',{method:'POST',headers:{'Content-Type':'application/json',...(token?{'Authorization':'Bearer '+token}:{})},body:'{}'});
 hint.textContent='正在按现有证据刷新研究队列…';
 try{
  let r=await post(secret);if(r.status===401){secret=prompt('请输入后端授权码');if(!secret){hint.textContent='已取消';return;}sessionStorage.setItem('aShareScanButtonSecret',secret);r=await post(secret);}
  const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.detail||'请求失败');
  hint.textContent='规则刷新完成：新增 '+(d.created||0)+'，未变 '+(d.unchanged||0)+'，人工保留 '+(d.manual_kept||0);
  loadPriorityOverview();loadPriorityList();
 }catch(e){hint.textContent='规则刷新失败：'+e.message;}
}
['pqStrategy','pqQueue','pqQuery'].forEach(id=>document.getElementById(id)?.addEventListener(id==='pqQuery'?'input':'change',loadPriorityList));
document.querySelectorAll('[data-pqcard]').forEach(c=>c.addEventListener('click',()=>{const sel=document.getElementById('pqQueue');if(sel){sel.value=c.dataset.pqcard;loadPriorityList();}}));
document.getElementById('pqRefresh')?.addEventListener('click',()=>{loadPriorityOverview();loadPriorityList();});
document.getElementById('pqAutoRefresh')?.addEventListener('click',refreshPriorityRules);
loadPriorityOverview();loadPriorityList();
})();
