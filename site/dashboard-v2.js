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
   {id:'research',label:'个股研究'},
  {id:'ai',label:'AI研究'},
  {id:'signals',label:'信号中心',placeholder:true,status:'技术观察池已接入；持久化信号引擎待接入',title:'信号生命周期与触发复核',body:'当前已根据真实候选扫描结果展示突破、回撤、修复等技术观察状态和对应价位。条件触发复核、信号历史、规则版本追踪仍待持久化引擎接入；当前不会生成买入指令，也不会连接券商。'},
  {id:'strategy',label:'策略表现',nodes:[performance],placeholder:true,status:'历史跟踪已接入；回测引擎待接入',title:'模拟组合与策略评估',body:'当前展示真实历史候选的3周、6周、12周跟踪结果；样本不足时不计算胜率。回测与模拟组合尚未接入，后续纳入交易成本、印花税、滑点、涨跌停、停牌、T+1和仓位约束。'},
  {id:'system',label:'系统监控',nodes:[quality,intraday,scan],placeholder:true,status:'静态数据在线；本地后端待接入',title:'数据质量与服务状态',body:'本页面当前读取 GitHub Pages 静态扫描结果，盘中观察由独立15分钟任务更新。Mac mini 本地后端、持久化任务队列、数据库状态与远程服务健康检查将在本地部署阶段接通。'}
 ];
 const nav=document.createElement('nav');nav.className='workspace-nav';nav.setAttribute('aria-label','研究工作区');
 const panels=document.createElement('div');panels.id='workspacePanels';
 const moved=new Set();
 groups.forEach((g,i)=>{
  const btn=document.createElement('button');btn.className='workspace-tab'+(i===0?' active':'');btn.type='button';btn.textContent=g.label;btn.dataset.panel=g.id;nav.appendChild(btn);
  const panel=document.createElement('section');panel.className='workspace-panel'+(i===0?' active':'');panel.id='panel-'+g.id;
  const heading=document.createElement('div');heading.className='panel-heading';heading.innerHTML='<h2>'+g.label+'</h2><span class="panel-caption">'+(i===0?'市场环境与全局数据':i===1?'动态候选，不设固定名额':i===2?'逐只核查证据和风险':i===3?'观察不等于交易':'研究系统状态')+'</span>';panel.appendChild(heading);
  (g.nodes||[]).forEach(n=>{if(n&&!moved.has(n)){panel.appendChild(n);moved.add(n);}});
  if(g.placeholder){const p=document.createElement('div');p.className='module-placeholder';p.innerHTML='<span class="module-status">'+(g.status||'待接入真实数据')+'</span><h3>'+g.title+'</h3><p>'+g.body+'</p>';panel.appendChild(p);}
  if(g.id==='research'){const p=document.createElement('div');p.className='card';p.innerHTML='<div class="k" id="researchDbMeta">正在连接 Mac mini 本地历史数据库…</div><div class="toolbar"><select id="researchStockSelect" style="min-width:220px;flex:1"><option value="">正在读取本地股票库…</option></select></div><div id="researchStockDetail" class="empty">个股研究将直接读取 Mac mini DuckDB 中的日线和估值记录。</div>';panel.appendChild(p);}
  if(g.id==='ai'){const p=document.createElement('div');p.className='card';p.id='aiResearchPack';p.innerHTML='<div class="top"><b>AI研究任务包</b><span class="module-status">离线生成 · 未调用模型</span></div><p class="panel-caption">每日成功扫描后自动生成研究材料。API 尚未配置，因此当前没有 AI 模型结论，也不会产生调用费用。</p><div id="aiPackMeta" class="empty">等待下一次成功扫描生成任务包</div><div id="aiPackCandidates"></div><div class="toolbar"><a id="aiPackJson" href="./data/ai_research_pack.json" target="_blank" rel="noopener">查看结构化 JSON</a><a id="aiPackMarkdown" href="./data/ai_research_pack.md" target="_blank" rel="noopener">查看研究任务 Markdown</a></div>';panel.appendChild(p);}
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
   ['扫描生成时间',d.updated_at?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(d.updated_at))+' 北京时间':'—'],
   ['行情快照时间',m.spot_as_of?new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(m.spot_as_of))+' 北京时间':'—'],
   ['行情数据源',m.spot_source||'—'],
   ['快照缓存年龄',m.spot_cache_age_minutes==null?'—':m.spot_cache_age_minutes+'分钟'],
   ['行情快照范围',m.universe||'—'],
   ['符合筛选条件',c.eligible_after_filters??'—'],
   ['已完成深度分析',c.analyzed??'—'],
   ['历史库覆盖股票',db.covered_symbols??0],
   ['历史行情最新交易日',db.last_trade_date||'—'],
   ['尚未覆盖股票',c.not_yet_covered??'—'],
   ['估值数据覆盖',c.valuation_covered_eligible??0],
   ['估值快照最新日期',c.valuation?.latest_date||'—'],
   ['指数数据源',d.indices?.source||'—'],
   ['行业数据源',d.industries?.source||'—'],
   ['实际完成分析覆盖率',Number(c.eligible_after_filters)>0?(Number(c.analyzed||0)/Number(c.eligible_after_filters)*100).toFixed(1)+'%':'—'],
   ['历史库覆盖率',Number(c.eligible_after_filters)>0?(Number(c.database_covered_eligible||0)/Number(c.eligible_after_filters)*100).toFixed(1)+'%':'—'],
   ['实时补查数量',c.live_fallback_analyzed??0],
   ['成交额口径',c.amount_estimated?'换手率与流通市值估算':'行情源成交额字段'],
   ['本轮扫描状态',c.partial?'部分覆盖':'完整覆盖/未知'],
   ['运行位置',location.hostname.includes('github.io')?'GitHub Pages 静态前端':'本地/自托管前端']
  ].map(([k,v])=>'<div class="system-item"><span class="panel-caption">'+k+'</span><b>'+String(v)+'</b></div>').join('');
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
 const LOCAL_DATABASE_API='https://mac-mini.tail3b4bf7.ts.net';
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
})();
