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
  if(g.id==='research'&&g.note){const p=document.createElement('div');p.className='module-placeholder';p.innerHTML='<span class="module-status">当前可用研究数据</span><h3>个股证据审查</h3><p>'+g.note+' 目前每只候选的技术证据、观察条件、估值字段和风险缺口已整合在“机会雷达”的研究卡片中。后续接入财务、行业、资金和事件数据后，将在此形成独立的个股研究档案。</p><button type="button" id="openRadarFromResearch" style="margin-top:12px">打开候选研究卡片</button>';panel.appendChild(p);}
  panels.appendChild(panel);
 });
 // Existing data sections are moved, not cloned, so the current render functions keep working.
 main.insertBefore(nav,main.firstChild);main.insertBefore(panels,nav.nextSibling);
 // Preserve original footer and move it outside the tab panels.
 const foot=main.querySelector('.foot');if(foot){foot.className='workspace-footer';}
 const activate=(id)=>{nav.querySelectorAll('button').forEach(x=>x.classList.toggle('active',x.dataset.panel===id));panels.querySelectorAll('.workspace-panel').forEach(x=>x.classList.toggle('active',x.id==='panel-'+id));};nav.addEventListener('click',e=>{const b=e.target.closest('button[data-panel]');if(b)activate(b.dataset.panel);});panels.addEventListener('click',e=>{if(e.target.id==='openRadarFromResearch')activate('radar');});
 // Keep candidate research available in both opportunity radar and individual research views.
 if(candidate){const researchPanel=document.querySelector('#panel-research');const copy=document.createElement('div');copy.className='panel-caption';copy.textContent='候选列表由同一份扫描数据驱动；可在“机会雷达”筛选，在这里查看研究证据。';researchPanel.insertBefore(copy,researchPanel.children[1]);}
 const meta=document.createElement('div');meta.className='workspace-footer';meta.textContent='辰午财经 · A股研究工作台 | 研究信号仅供人工复核 · 不自动下单';main.appendChild(meta);
})();
