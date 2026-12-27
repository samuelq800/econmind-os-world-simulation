import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

// Keep the selected prototype byte-identical. These public display patches
// touch only the static output; the exact preimages and patch spans are pinned.
const inputSha256 = Object.freeze({
  'countries/countries.css':
    'bc1dceb1926d5ee2b809c1af481a6ac6c23a4f6cf1548efc99e8f320e4b10326',
  'countries/countries.js':
    '4a0c417b7938154d7439eff9fdd52afb9c8c5e09f92294eae316763856992685',
  'country-game.css':
    '2b56adbede42203b9b940ece3d34f50871f6d8b2eff13d42f7162004f03f6a7a',
  'country-game.js':
    '4e3bc7e6fe764e8988f2b025bb72af683953223fff2fa3dc9fa3a7299de0d901',
  'i18n.js': 'b5891fd64d632086cee094c1638b109a6257d63755f82f5246e9de63638cc35f',
  'locales/dictionary.json':
    '2627ad2c5968377763f8f8d48704ff0bdcb7f283e139f0f45dfdd07e350ebfb1',
  'locales/english-source.json':
    '1a897394836967cbfd398e7652dcf07b4418598a289851880fd681e44f213b56',
  'locales/phrases.json':
    '94c651cd0c80f437937cc8285584183b40eed7f96a9f3a57f495e2c191d50c58',
  'locales/coverage.json':
    'b20f06f361f9c72515b0ec45d4ddf724e9de6d92ed4dcefb0e4395d4eeaa72a3',
});
// Each hunk is [UTF-16 offset, selected text, display replacement].
// Descending offsets keep the original spans stable while applying hunks.
const replacements = {
  'countries/countries.css': [
    [
      15552,
      '',
      '@media(max-width:360px){.atlas-country:after{background:linear-gradient(transparent,#021821f2)}}\n',
    ],
  ],
  'countries/countries.js': [
    [
      13877,
      "function fillAtlas(){const list=countries.filter(c=>(c.name.toLowerCase().includes(search.toLowerCase())||c.number.includes(search))&&(countryFilter==='all'||(countryFilter==='coast')===c.coastal));document.querySelector('#country-count').textContent=list.length+' / 70 国';document.querySelector('#atlas-grid').innerHTML=list.map(c=>`<a class=\"atlas-country ${c.id===country.id?'selected':''}\" href=\"${countryHref(c.number)}\"><img src=\"${asset(c.scene)}\" alt=\"\" loading=\"lazy\"><div><small>${c.number} / ${c.climate}</small><h3>${c.name}</h3><p>${c.facilities} 处设施 · ${c.resources} 处资源</p></div><span>↗</span></a>`).join('')||'<p class=\"empty-state\">没有匹配的国家。</p>'}\n",
      "function fillAtlas(){const list=countries.filter(c=>(c.name.toLowerCase().includes(search.toLowerCase())||c.number.includes(search))&&(countryFilter==='all'||(countryFilter==='coast')===c.coastal));document.querySelector('#country-count').textContent=list.length+' / 70 国';document.querySelector('#atlas-grid').innerHTML=list.map(c=>`<a class=\"atlas-country ${c.id===country.id?'selected':''}\" href=\"${countryHref(c.number)}\"><img src=\"${asset(c.scene)}\" alt=\"\" loading=\"lazy\"><div><small>${c.number} / ${c.climate}</small><h3>${c.name}</h3><p>${c.facilities} 处设施 · ${c.resources} 处资源</p></div><span>↗</span></a>`).join('')||'<p class=\"empty-state\">没有匹配的国家。</p>';\n // The single visible match should not wait behind offscreen atlas cards.\n if(search.trim()&&list.length===1){\n  const match=document.querySelector('#atlas-grid .atlas-country img');\n  if(match){match.loading='eager';match.fetchPriority='high';}\n }\n}\n",
    ],
    [
      6301,
      'mountAtlasReturn();updateView();',
      `mountAtlasReturn();
 const dialog = document.querySelector('#atlas-dialog');
 dialog.addEventListener('close', () => {
  if (dialog.open || url.searchParams.get('view') !== 'atlas') return;
  url.searchParams.delete('view');
  // Numbered pages redirect home without the flag. Load the gallery shell so relative assets still resolve.
  if (document.body.dataset.country) {
   url.pathname = base.pathname;
   if (!url.searchParams.has('country')) url.searchParams.set('country', country.number);
   location.replace(url.href);
   return;
  }
  history.replaceState(history.state, '', url);
 });
 updateView();`,
    ],
    [
      4306,
      'aria-label="${esc(country.name)}互动地图"',
      'aria-label="${esc(country.name)} · 互动地图"',
    ],
  ],
  'country-game.css': [
    [
      21537,
      '',
      '\n/* The public drawer floats over the country, not over a page-sized scroll box. */\n@media (min-width: 601px) {\n  .country-map-home .country-game div.national-drawer {\n    position: fixed;\n    top: clamp(12px, 12dvh, 110px);\n    bottom: auto;\n    max-height: calc(100dvh - clamp(12px, 12dvh, 110px) - 16px);\n    overscroll-behavior: contain;\n  }\n\n  .country-map-home .country-game div.national-drawer .national-drawer-head {\n    position: sticky;\n    top: -20px;\n    z-index: 1;\n    margin: -20px -20px 16px;\n    padding: 20px 20px 12px;\n    background: #f9f1db;\n  }\n}\n\n.national-drawer-links {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 10px;\n  margin-top: 18px;\n}\n\n.national-drawer-links :is(button, a) {\n  display: inline-grid;\n  align-items: center;\n  min-height: 44px;\n  padding: 8px 14px;\n  border: 1px solid #bbaa72;\n  border-radius: 8px;\n  background: #fff9e8;\n  color: #294a42;\n  font: inherit;\n}\n\n.national-site-list [aria-current="true"] {\n  outline: 2px solid #356a5a;\n  outline-offset: -2px;\n}\n',
    ],
  ],
  // Keep the source records, units and field references verbatim while localizing the drawer controls.
  'country-game.js': [
    [
      44880,
      " commands.codex=()=>{mapHome();commands['country-functions']();};\n",
      " commands.codex=()=>{if(view!=='country-home')mapHome();commands['country-functions']();};\n",
    ],
    [
      44257,
      '  drawer(\'World module unavailable\',`<p role="status" class="national-drawer-note">${esc(module.title)} · World 实时数据与命令接口尚未接通；不能使用本地样例结算。</p><p class="national-drawer-note">No World command was submitted. Country opening data remains read only.</p><button data-cmd="country-home">Return to country home →</button>`);\n',
      '  const panel=document.querySelector(\'.national-drawer\');\n  const fromList=!!panel&&!panel.hidden&&panel.dataset.drawerView===\'action-list\';\n  if(fromList)actionListScroll=panel.scrollTop;\n  drawer(\'Official action unavailable in preview\',`<p role="status" class="national-drawer-note">${esc(module.title===\'VAT\'?\'增值税\':module.title)} · This public view cannot submit official actions.</p><p class="national-drawer-note">No World command was submitted. Country opening data remains read only.</p><p class="national-drawer-note">For your official office, use My Team in Season 1 when your seat and World are ready.</p><div class="national-drawer-links">${fromList?`<button type="button" data-cmd="country-functions" data-restore-module="${esc(module.id)}">Back to office actions</button>`:\'<button type="button" data-cmd="country-dismiss">Back to country map</button>\'}<a href="https://econmind.group/season1/">Open Season 1</a></div>`,\'action-blocked\');\n',
    ],
    [
      43801,
      " commands['country-functions']=()=>drawer('All office actions',`<div class=\"national-site-list\">${catalog.modules.filter(m=>m.role===roles[role].code).map(m=>`<button data-cmd=\"country-module\" data-module=\"${m.id}\"><h3>${esc(m.title==='VAT'?'增值税':m.title)}</h3><small>${m.fields.length} parameters ↗</small></button>`).join('')}</div>`);\n // Country modules remain fail-closed; do not hide HOME before that guard resolves.\n",
      " function officeActions(restoreModule){\n  drawer('All office actions',`<div class=\"national-site-list\">${catalog.modules.filter(m=>m.role===roles[role].code).map(m=>`<button data-cmd=\"country-module\" data-module=\"${m.id}\" type=\"button\"><h3>${esc(m.title==='VAT'?'增值税':m.title)}</h3><small>${m.fields.length} parameters ↗</small></button>`).join('')}</div>`,'action-list',restoreModule?actionListScroll:0,restoreModule?el=>[...el.querySelectorAll('[data-cmd=\"country-module\"]')].find(button=>button.dataset.module===restoreModule):undefined);\n }\n commands['country-functions']=button=>officeActions(button?.dataset.restoreModule);\n",
    ],
    [
      41720,
      " commands['country-dismiss']=()=>{sourceRequest++;sourceSession.cancel();document.querySelector('.national-drawer').hidden=true;const trigger=drawerReturnFocus?.isConnected?drawerReturnFocus:drawerReturnSelector?document.querySelector(drawerReturnSelector):null;trigger?.focus();};\n commands['country-sites']=()=>drawer('Local sites',`<div class=\"national-site-list\">${c().facilities.map(site=>`<button data-cmd=\"country-site\" data-id=\"${site.id}\"><small>${site.id}</small><h3>${site.record.name}</h3><p>${n(site.record.requiredWorkers)} people · ${n(site.record.requiredPowerMW)} MW</p><span>${site.record.operational?'Marked operational in opening source':'Proposal · not commissioned'}</span></button>`).join('')}</div>`);\n commands['country-site']=b=>{plan.site=b.dataset.id;if(!office.national)plan.amount=0;storePlan();mapHome();if(office.national)drawer(f().record.name,`<p class=\"national-drawer-note\">${n(f().record.requiredWorkers)} people · ${n(f().record.requiredPowerMW)} MW</p><p class=\"national-drawer-note\">${f().record.operational?'Marked operational in opening source':'Proposal · not commissioned'}</p>`);};\n",
      " commands['country-dismiss']=()=>{sourceRequest++;sourceSession.cancel();document.querySelector('.national-drawer').hidden=true;const trigger=drawerReturnFocus?.isConnected?drawerReturnFocus:drawerReturnSelector?document.querySelector(drawerReturnSelector):null;trigger?.focus({preventScroll:true});};\n function localSites(restore=false){\n  drawer('Local sites',`<div class=\"national-site-list\">${c().facilities.map(site=>`<button type=\"button\" data-cmd=\"country-site\" data-id=\"${esc(site.id)}\"${site.id===f().id?' aria-current=\"true\"':''}><small>${esc(site.id)}</small><h3>${esc(site.record.name)}</h3><p>${n(site.record.requiredWorkers)} people · ${n(site.record.requiredPowerMW)} MW</p><span>${site.record.operational?'Marked operational in opening source':'Proposal · not commissioned'}</span></button>`).join('')}</div>`,'site-list',restore?siteListScroll:0,restore?el=>[...el.querySelectorAll('[data-cmd=\"country-site\"]')].find(button=>button.dataset.id===f().id):undefined);\n }\n function updateSelectedSite(root,site){\n  const {record,id}=site;\n  const selected=root.querySelector('[data-selected-site]');\n  if(!office.national){\n   selected.textContent=record.name;\n   root.querySelector('.national-play h2').textContent=record.name;\n   root.querySelector('.national-play-heading [data-cmd=\"country-sites\"]').textContent=id+' ▾';\n  }\n  root.querySelector('.national-destination span').textContent=id;\n  root.querySelector('.national-destination strong').textContent=record.name;\n  root.querySelector('.national-destination small').textContent=record.operational?'Marked operational in opening source · not live':'Opening proposal · not commissioned';\n  root.querySelector('.national-lesson').textContent=derived().lesson;\n  root.querySelectorAll('.national-site-pins [data-id]').forEach(pin=>pin.classList.toggle('selected',pin.dataset.id===id));\n  refreshMetricLinks();\n  positionSites();\n  updatePlan();\n }\n commands['country-sites']=button=>localSites(button?.dataset.restore==='true');\n commands['country-site']=button=>{\n  const root=document.querySelector('.country-game');\n  const site=c().facilities.find(candidate=>candidate.id===button.dataset.id);\n  if(!root||!site)return;\n  const panel=root.querySelector('.national-drawer');\n  const fromList=!panel.hidden&&panel.dataset.drawerView==='site-list';\n  if(fromList)siteListScroll=panel.scrollTop;\n  if(f().id!==site.id&&!office.national)plan.amount=0;\n  plan.site=site.id;\n  // Never remount the geography canvas for a local site highlight.\n  updateSelectedSite(root,site);\n  drawer(site.record.name,`<p class=\"national-drawer-note\" data-no-translate>${esc(site.id)}</p><p class=\"national-drawer-note\">${n(site.record.requiredWorkers)} people · ${n(site.record.requiredPowerMW)} MW</p><p class=\"national-drawer-note\">${site.record.operational?'Marked operational in opening source':'Proposal · not commissioned'}</p>${fromList?'<div class=\"national-drawer-links\"><button type=\"button\" data-cmd=\"country-sites\" data-restore=\"true\">Back to local sites</button></div>':''}`,'site-detail');\n };\n",
    ],
    [40909, 'Reading ${esc(slug)}…', 'Reading source · ${esc(slug)}…'],
    [
      39883,
      '<pre class="national-source-json"',
      '<pre class="national-source-json" data-no-translate',
    ],
    [39191, '${result.total} records', 'Records: ${result.total}'],
    [
      38515,
      '<pre class="national-source-json"',
      '<pre class="national-source-json" data-no-translate',
    ],
    [
      38408,
      '<p class="national-drawer-note"',
      '<p class="national-drawer-note" data-no-translate',
    ],
    [38358, '<small', '<small data-no-translate'],
    [37957, '</div>`);}', "</div>`,'source-list');}"],
    [
      36195,
      '  el.innerHTML=`<div class="national-drawer-head"><h2>${title}</h2><button data-cmd="country-dismiss" aria-label="Close">×</button></div>${body}`;\n  el.querySelector(\'button\')?.focus();window.EconI18n?.refresh();\n',
      '  el.innerHTML=`<div class="national-drawer-head"><h2>${esc(title)}</h2><button type="button" data-cmd="country-dismiss" aria-label="Close">×</button></div>${body}`;\n  el.scrollTop=scroll;\n  const target=focusItem?.(el)||el.querySelector(\'button\');\n  target?.focus({preventScroll:true});window.EconI18n?.refresh();\n',
    ],
    [
      35733,
      '',
      `  // Preserve the selected dossier through loading, detail and retry, but never across closes.
  if(el.hidden)sourceReturn=null;
  else if(el.dataset.drawerView==='source-list')sourceReturn={slug:sourceSelected,top:el.scrollTop};
  if(drawerView==='source-list'&&sourceReturn){
   const {slug,top}=sourceReturn;
   sourceReturn=null;
   scroll=top;
   focusItem=panel=>[...panel.querySelectorAll('[data-slug]')].find(row=>row.dataset.slug===slug);
  }
  el.dataset.drawerView=drawerView;
`,
    ],
    [
      35441,
      '  if(document.activeElement&&!el.contains?.(document.activeElement)){\n',
      '  if(el.hidden&&document.activeElement&&!el.contains?.(document.activeElement)){\n',
    ],
    [
      35300,
      ' function drawer(title,body){\n',
      " function drawer(title,body,drawerView='detail',scroll=0,focusItem){\n",
    ],
    [
      32254,
      "root.querySelector('.national-tools').append(sourceButton);\n",
      `root.querySelector('.national-tools').append(sourceButton);
 // Native Tab navigation can leave part of the focused button outside a short viewport.
 root.addEventListener('focusin',({target})=>{
  if(!target.matches('.national-tokens button:focus-visible, .national-tools button:focus-visible'))return;
  const {top,bottom}=target.getBoundingClientRect();
  const height=window.innerHeight, inset=6; // Leave room for the keyboard focus ring.
  if(bottom<=0||top>=height)return;
  if(top<inset)window.scrollBy({top:Math.floor(top)-inset,behavior:'instant'});
  else if(bottom>height-inset)window.scrollBy({top:Math.ceil(bottom)+inset-height,behavior:'instant'});
 });
`,
    ],
    [
      32225,
      "sourceButton.textContent='◈'",
      "sourceButton.textContent='Official source intel'",
    ],
    [
      29828,
      '<p class="national-lesson">${derived().lesson}</p>',
      '<details class="plan-math"><summary>How this estimate works</summary><p class="national-lesson">${derived().lesson}</p></details>',
    ],
    [
      29716,
      '<div class="national-reading">',
      '<div class="national-reading" aria-live="polite" aria-atomic="true">',
    ],
    [29252, '<span>${office.step}', '<span>${(i+1)*office.step}'],
    [
      28964,
      '<div class="national-tokens">',
      '<p class="plan-guide">Adjust the amount to preview the result. Local plans cannot send orders.</p><div class="national-tokens">',
    ],
    [
      28784,
      '<small>${office.label}</small>',
      '<small id="plan-title">${office.label}</small>',
    ],
    [
      28675,
      '<section class="national-play"',
      '<section class="national-play" aria-labelledby="plan-title"',
    ],
    [28658, '>⌖</button>', '>Local sites</button>'],
    [28570, '>◷</button>', '>Decision record</button>'],
    [28472, '>▤</button>', '>All office actions</button>'],
    [
      28349,
      '<nav class="national-tools">',
      '<nav class="national-tools" aria-label="Office tools">',
    ],
    [
      18195,
      '<p class="national-drawer-note"',
      '<p class="national-drawer-note" data-no-translate',
    ],
    [
      18093,
      '<p class="national-drawer-note"',
      '<p class="national-drawer-note" data-no-translate',
    ],
    [
      17983,
      '<p class="national-drawer-note"',
      '<p class="national-drawer-note" data-no-translate',
    ],
    [17677, '<span', '<span data-no-translate'],
    [17539, '<strong', '<strong data-no-translate'],
    [
      6933,
      '',
      ' let siteListScroll=0, actionListScroll=0, sourceReturn=null;\n',
    ],
    [
      6160,
      "stocks:['commodityId','available','bufferDays']",
      "stocks:['commodityId','available','unit','bufferDays']",
    ],
  ],
  'i18n.js': [
    [
      3809,
      "control.querySelectorAll('button').forEach",
      "control.setAttribute('aria-label',translate('Interface language'));control.querySelectorAll('button').forEach",
    ],
    [
      3575,
      "control.setAttribute('aria-label','Interface language');",
      "control.setAttribute('role','group');",
    ],
    [
      3440,
      "let control=document.querySelector('#language-switch')",
      "// The map owns its text and opts out of the generic translation pass.\n const mapTools=document.querySelector('.country-game nav.national-map-toolbar:not([aria-labelledby])');\n if(mapTools){\n  const previous=mapTools.getAttribute('aria-label'),label=translate('Map tools');\n  if(previous!==label&&[null,'Map tools',englishSource['Map tools']].includes(previous))mapTools.setAttribute('aria-label',label);\n }\n let control=document.querySelector('#language-switch')",
    ],
    [
      1505,
      " return output.replace(/(\\d[\\d,.]*)\\s*人次/g,'$1 visits').replace(/(\\d[\\d,.]*)\\s*人/g,'$1 people').replace(/(\\d[\\d,.]*)\\s*台/g,'$1 units').replace(/(\\d[\\d,.]*)\\s*点/g,'$1 points').replace(/(\\d[\\d,.]*)\\s*项/g,'$1 items').replace(/(\\d[\\d,.]*)\\s*日/g,'$1 days').replace(/(\\d[\\d,.]*)\\s*国/g,'$1 countries').replace(/(\\d[\\d,.]*)\\s*处设施/g,'$1 sites').replace(/(\\d[\\d,.]*)\\s*处资源/g,'$1 resources').replace(/\\s*\\/日/g,' / day').replace(/；/g,'; ').replace(/，/g,', ').replace(/。/g,'. ').replace(/、/g,', ');\n",
      " return output.replace(/(\\d[\\d,.]*)\\s*人次/g,'$1 visits').replace(/(\\d[\\d,.]*)\\s*人/g,'$1 people').replace(/(\\d[\\d,.]*)\\s*台/g,'$1 units').replace(/(\\d[\\d,.]*)\\s*点/g,'$1 points').replace(/(\\d[\\d,.]*)\\s*项/g,'$1 items').replace(/(\\d[\\d,.]*)\\s*日/g,'$1 days').replace(/(\\d[\\d,.]*)\\s*国/g,'$1 countries').replace(/\\s*\\/日/g,' / day').replace(/；/g,'; ').replace(/，/g,', ').replace(/。/g,'. ').replace(/、/g,', ');\n",
    ],
    [
      363,
      " function translate(value){if(language==='zh'){const source=value.trim();if(englishSource[source])return value.replace(source,englishSource[source]);let result=value;for(const [en,zh] of englishEntries)result=result.split(en).join(zh);return result;}const text=value.trim();if(dictionary[text])return value.replace(text,dictionary[text]);if(!/[\\u3400-\\u9fff]/.test(value))return value;let output=value.replace(/公布 (\\d+) 人到岗目标，截止第 (\\d+) 日/g,'Published target: $1 workers in post by day $2').replace(/向(.+?)发放 ([\\d.,]+M?) LNY 抵押贷款/g,'Secured loan to $1: $2 LNY').replace(/安排 (\\d+) 人入职，第 (\\d+) 日到岗/g,'Assigned $1 workers to start on day $2').replace(/([\\d.,]+)\\s*亿\\s*人?/g,(_,n)=>(Number(n.replaceAll(',',''))*100).toLocaleString('en-US',{maximumFractionDigits:2})+' million ').replace(/([\\d.,]+)\\s*万\\s*人?/g,(_,n)=>(Number(n.replaceAll(',',''))*10).toLocaleString('en-US',{maximumFractionDigits:2})+' thousand ').replace(/约\\s*(\\d+)\\s*小时\\s*(\\d+)\\s*分钟后/g,'In about $1h $2m').replace(/约\\s*(\\d+)\\s*分钟后/g,'In about $1m').replace(/第\\s*(\\d+)\\s*(?:模拟)?日/g,'Day $1');\n",
      " // Generated commodity names contain raw codes. Translate their display labels, never the source record or ID.\n const siteChinese={'GRAIN区域生产群':'谷物区域生产集群','STEEL区域生产群':'钢铁区域生产集群','REFINED_FUEL区域生产群':'成品油区域生产集群','MACHINERY区域生产群':'机械区域生产集群','SEMICONDUCTORS区域生产群':'半导体区域生产集群','BATTERIES区域生产群':'电池区域生产集群'};\n function translate(value){if(language==='zh'){const source=value.trim();const exact=englishSource[source]||source;if(Object.hasOwn(siteChinese,exact))return value.replace(source,siteChinese[exact]);if(englishSource[source])return value.replace(source,englishSource[source]);let result=value;for(const [en,zh] of englishEntries)result=result.split(en).join(zh);return result;}const text=value.trim();if(dictionary[text])return value.replace(text,dictionary[text]);if(!/[\\u3400-\\u9fff]/.test(value))return value;let output=value.replace(/公布 (\\d+) 人到岗目标，截止第 (\\d+) 日/g,'Published target: $1 workers in post by day $2').replace(/向(.+?)发放 ([\\d.,]+M?) LNY 抵押贷款/g,'Secured loan to $1: $2 LNY').replace(/安排 (\\d+) 人入职，第 (\\d+) 日到岗/g,'Assigned $1 workers to start on day $2').replace(/([\\d.,]+)\\s*亿\\s*人?/g,(_,n)=>(Number(n.replaceAll(',',''))*100).toLocaleString('en-US',{maximumFractionDigits:2})+' million ').replace(/([\\d.,]+)\\s*万\\s*人?/g,(_,n)=>(Number(n.replaceAll(',',''))*10).toLocaleString('en-US',{maximumFractionDigits:2})+' thousand ').replace(/约\\s*(\\d+)\\s*小时\\s*(\\d+)\\s*分钟后/g,'In about $1h $2m').replace(/约\\s*(\\d+)\\s*分钟后/g,'In about $1m').replace(/第\\s*(\\d+)\\s*(?:模拟)?日/g,'Day $1');\n // Consume full numeric labels before phrase-level words like “资源” can split them.\n output=output.replace(/(\\d[\\d,.]*)\\s*处(设施|资源)/g,(_,count,kind)=>count+' '+(kind==='设施'?'site':'resource')+(Number(count.replaceAll(',',''))===1?'':'s'));\n",
    ],
  ],
};
const copy = {
  '调整数值即可试算。本地方案无法发送指令。':
    'Adjust the amount to preview the result. Local plans cannot send orders.',
  地图工具: 'Map tools',
  操作台工具: 'Office tools',
  界面语言: 'Interface language',
  试算依据: 'How this estimate works',
  官方来源资料: 'Official source intel',
  来源资料: 'Source intel',
  '选定来源 · 非实时世界 · 只读':
    'Selected source · Not live World · Read only',
  '正在读取资料目录…': 'Reading source catalogue…',
  '正在读取来源 ·': 'Reading source ·',
  份来源资料: 'source dossiers',
  本部门: 'YOUR OFFICE',
  全部档案: 'FULL ARCHIVE',
  仅显示本国记录: 'Filtered to this country',
  全球来源: 'Global source',
  '← 全部资料': '← All dossiers',
  '原始单位 · 提案未执行': 'Source units · Proposals unexecuted',
  '本国 · 记录数': 'This country · Records',
  '全球来源 · 记录数': 'Global source · Records',
  '本国暂无来源记录。': 'No source row for this country.',
  '本页没有更多来源记录。': 'No more source records on this page.',
  '来源暂不可用，未使用替代值。': 'Source unavailable. No value substituted.',
  '来源校验失败，未使用替代值。': 'Source check failed. No value substituted.',
  '未连接来源，未使用替代值。': 'Source not connected. No value substituted.',
  '重新读取 →': 'Retry read →',
  查看全部来源字段: 'Inspect all source fields',
  '下一页来源记录 →': 'Next source records →',
  '下一段地图数据 →': 'Next map fragment →',
  GRAIN区域生产群: 'Grain production cluster',
  STEEL区域生产群: 'Steel production cluster',
  REFINED_FUEL区域生产群: 'Refined fuel production cluster',
  MACHINERY区域生产群: 'Machinery production cluster',
  SEMICONDUCTORS区域生产群: 'Semiconductor production cluster',
  BATTERIES区域生产群: 'Battery production cluster',
  住房区域服务群: 'Regional housing services cluster',
  医院区域服务群: 'Regional hospital services cluster',
  基础教育区域服务群: 'Regional basic education services cluster',
  储能区域设施群: 'Regional energy storage cluster',
  国家战略与生产库存库群: 'National strategic and production warehouses',
  国家电网区域设施群: 'Regional national grid facilities',
  太阳能区域设施群: 'Regional solar facilities',
  风能区域设施群: 'Regional wind facilities',
  国家海港集群: 'National seaport cluster',
  返回本地设施: 'Back to local sites',
  返回部门动作列表: 'Back to office actions',
  返回国家地图: 'Back to country map',
  '此为预览，无法执行正式动作': 'Official action unavailable in preview',
  '公开视图不能提交正式动作。':
    'This public view cannot submit official actions.',
  '未提交任何 World 指令。国家开局资料仍然只读。':
    'No World command was submitted. Country opening data remains read only.',
  '席位已分配且 World 就绪后，请从第一赛季的「我的队伍」进入正式部门。':
    'For your official office, use My Team in Season 1 when your seat and World are ready.',
  打开第一赛季: 'Open Season 1',
};

export const playerPreviewInputPaths = Object.freeze(Object.keys(inputSha256));

export function derivePlayerPreviewFile(file, source) {
  if (
    !Object.hasOwn(inputSha256, file) ||
    createHash('sha256').update(source).digest('hex') !== inputSha256[file]
  ) {
    throw new Error('PLAYER_PREVIEW_DISPLAY_INPUT_MISMATCH:' + file);
  }
  if (Object.hasOwn(replacements, file)) {
    let result = source;
    for (const [offset, before, after] of replacements[file]) {
      if (result.slice(offset, offset + before.length) !== before) {
        throw new Error('PLAYER_PREVIEW_DISPLAY_ANCHOR_MISMATCH:' + file);
      }
      result =
        result.slice(0, offset) + after + result.slice(offset + before.length);
    }
    if (file === 'country-game.css') {
      result +=
        '\n' +
        readFileSync(
          new URL('./player-country-plan.css', import.meta.url),
          'utf8',
        );
    }
    return result;
  }
  const parsed = JSON.parse(source);
  if (file === 'locales/coverage.json') {
    return JSON.stringify(
      { ...parsed, entries: parsed.entries + Object.keys(copy).length },
      null,
      2,
    );
  }
  const localized =
    file === 'locales/english-source.json'
      ? Object.fromEntries(Object.entries(copy).map(([zh, en]) => [en, zh]))
      : copy;
  return JSON.stringify({ ...parsed, ...localized });
}

export async function publishPlayerPreviewUx(outputRoot) {
  const dir = new URL('season1-immersive/', outputRoot);
  const outputs = await Promise.all(
    playerPreviewInputPaths.map(async (file) => {
      const url = new URL(file, dir);
      return [url, derivePlayerPreviewFile(file, await readFile(url, 'utf8'))];
    }),
  );
  for (const [url, bytes] of outputs) await writeFile(url, bytes);
}
