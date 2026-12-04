
const API_URL = (localStorage.getItem('ha_tv_api_url') || 'https://ha-tv-server.onrender.com').replace(/\/+$/, '');
// لتغيير عنوان API من جلسة المتصفح: window.setHaTvApiUrl('https://your-render-service.onrender.com')
window.setHaTvApiUrl = (url) => { const value = String(url || '').trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(value)) throw new Error('أدخل عنوان API يبدأ بـ http:// أو https://'); localStorage.setItem('ha_tv_api_url', value); location.reload(); };
window.resetHaTvApiUrl = () => { localStorage.removeItem('ha_tv_api_url'); location.reload(); };
function saveApiUrl(){ const el = $('cfgApiUrl'); const value = (el.value || '').trim().replace(/\/+$/, ''); if(!/^https?:\/\//i.test(value)){ toast('أدخل عنواناً صحيحاً يبدأ بـ https://','err'); return; } localStorage.setItem('ha_tv_api_url', value); toast('تم حفظ عنوان API، سيتم تحديث الصفحة'); setTimeout(() => location.reload(), 500); }
function resetApiUrl(){ localStorage.removeItem('ha_tv_api_url'); location.reload(); }

const state = { operator: 'Master Admin', channels: [], codes: [], tab: 'all', health: {}, token: null, chPage: 1, sel: new Set(), editId: null };

const SECTIONS = {
  dashboard:['الإحصائيات','نظرة عامة على النظام'],
  appconfig:['إعدادات التطبيق','الصيانة والرسائل والنسخ الاحتياطي'],
  renewals:['للتجديد','العملاء الذين ينتهي اشتراكهم قريباً'],
  duplicates:['كاشف التكرار','القنوات المكررة ودمجها'],
  reports:['بلاغات القنوات','القنوات التي أبلغ عنها المشتركون'],
  analytics:['التقارير','الدخل والاشتراكات خلال آخر 6 أشهر'],
  channels:['القنوات والروابط','إضافة وإدارة قنوات البث'],
  importm3u:['استيراد M3U','إضافة قنوات دفعة واحدة'],
  bouquetmaker:['صانع الباقات','اختر باقاتك من اشتراك IPTV وأنشئها دفعة واحدة'],
  categories:['التصنيفات','تنظيم القنوات في مجموعات'],
  generator:['مولد الأكواد','إنشاء أكواد تفعيل جديدة'],
  activecodes:['الأكواد والأجهزة','مراقبة المشتركين والأجهزة المرتبطة'],
  healthchecker:['فحص الروابط','التأكد من عمل القنوات'],
  iptvchecker:['فاحص IPTV','فحص حساب Xtream وقوائم M3U'],
  matches:['المباريات والـ EPG','جدول البث'],
  subscriptions:['الباقات والأسعار','خطط الاشتراك'],
  operators:['المشغلون','حسابات فريق الإدارة'],
  notifications:['الإشعارات','رسائل لجميع الأجهزة'],
  audit:['سجل العمليات','تتبع كل التغييرات']
};

/* ---------- Helpers ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function fmtDate(v, dateOnly){
  if(!v) return '—';
  const d = new Date(v); if(isNaN(d)) return '—';
  return dateOnly ? d.toLocaleDateString('ar-TN') : d.toLocaleString('ar-TN',{dateStyle:'medium',timeStyle:'short'});
}
function toast(msg, type='ok'){
  const icons = {ok:'fa-circle-check',err:'fa-circle-xmark',warn:'fa-triangle-exclamation',info:'fa-circle-info'};
  const t = document.createElement('div');
  t.className = 'toast ' + type;
  t.innerHTML = `<i class="fa-solid ${icons[type]}"></i><span>${esc(msg)}</span>`;
  $('toasts').appendChild(t);
  setTimeout(()=>{ t.classList.add('out'); setTimeout(()=>t.remove(),300); }, 3800);
}
function confirmBox(text, title='تأكيد العملية'){
  return new Promise(res=>{
    $('mTitle').textContent = title; $('mText').textContent = text;
    $('modalBg').classList.add('show');
    const done = v => { $('modalBg').classList.remove('show'); res(v); };
    $('mYes').onclick = () => done(true);
    $('mNo').onclick = () => done(false);
  });
}
function formBox(title, fields, okLabel, extraHtml){
  return new Promise(res => {
    $('fTitle').textContent = title;
    $('formBody').innerHTML = fields.map((f, i) => '<div class="field"><label>' + esc(f.label) + '</label>' +
      (f.type === 'select'
        ? '<select class="input" id="ff' + i + '">' + f.options.map(o => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(f.value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>'
        : '<input class="input" id="ff' + i + '" type="' + (f.type || 'text') + '" value="' + esc(f.value || '') + '"' + (f.placeholder ? ' placeholder="' + esc(f.placeholder) + '"' : '') + '>') + '</div>').join('') + (extraHtml || '');
    $('fNo').hidden = !!extraHtml && !fields.length;
    $('fOk').textContent = okLabel || 'حفظ';
    $('formBg').classList.add('show');
    const done = v => { $('formBg').classList.remove('show'); res(v); };
    $('fOk').onclick = () => done(fields.map((f, i) => $('ff' + i).value));
    $('fNo').onclick = () => done(null);
    const first = $('ff0'); if(first) first.focus();
  });
}
const DEFAULT_CC = '216'; // رمز الدولة للأرقام المحلية ذات 8 أرقام (غيّره إن لزم)
function waPhone(c){
  let d = String(c.customer_phone || '').replace(/\D/g, '').replace(/^00/, '');
  if(d.length === 8) d = DEFAULT_CC + d;
  return d;
}
function waLink(c){
  const d = waPhone(c);
  const left = c.expires_at ? Math.ceil((new Date(c.expires_at) - Date.now()) / 864e5) : null;
  const who = c.customer_name ? ' ' + c.customer_name : '';
  const msg = left !== null && left < 0 ? 'مرحباً' + who + '، انتهى اشتراكك في HA TV. هل ترغب في التجديد؟'
    : left !== null ? 'مرحباً' + who + '، اشتراكك في HA TV ينتهي بعد ' + left + ' يوم. هل ترغب في التجديد؟' : 'مرحباً' + who;
  return 'https://wa.me/' + d + '?text=' + encodeURIComponent(msg);
}
let wakeShown = false;
async function api(path, method='GET', body, ms=35000){
  const opt = { method, headers:{} };
  if(state.token) opt.headers['Authorization'] = 'Bearer ' + state.token;
  if(body !== undefined){ opt.headers['Content-Type']='application/json'; opt.body = JSON.stringify(body); }
  const tries = method === 'GET' ? 2 : 1;
  const slow = setTimeout(() => { if(!wakeShown){ wakeShown = true; toast('السيرفر يستيقظ… قد يستغرق ذلك نصف دقيقة','info'); } }, 6000);
  let res;
  try{
    for(let i = 0; i < tries; i++){
      const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms);
      try{ res = await fetch(API_URL + path, { ...opt, signal: ctrl.signal }); break; }
      catch(e){ if(i === tries - 1) throw e; }
      finally{ clearTimeout(t); }
    }
  } finally { clearTimeout(slow); }
  if(res.status === 401 && state.token){ doLogout(); throw new Error('HTTP 401'); }
  let json = null;
  try { json = await res.json(); } catch(e) {}
  if(!json) { if(!res.ok) throw new Error('HTTP ' + res.status); return { success: true }; }
  return json;
}
function setBusy(btn, busy, html){
  if(busy){ btn.dataset.html = btn.innerHTML; btn.disabled = true; btn.innerHTML = '<span class="spin"></span> جاري التنفيذ…'; }
  else { btn.disabled = false; btn.innerHTML = html || btn.dataset.html; }
}
const emptyRow = (cols, icon, title, text='') => `<tr><td colspan="${cols}"><div class="empty"><i class="fa-solid ${icon}"></i><b>${title}</b>${text}</div></td></tr>`;
function setServerStatus(ok){
  $('srvDot').className = 'dot ' + (ok ? 'on' : 'off');
  $('srvText').textContent = ok ? 'السيرفر متصل' : 'السيرفر غير متاح';
}

/* ---------- Login ---------- */
function togglePw(btn){
  const inp = $('loginPassword'); const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  btn.firstElementChild.className = 'fa-solid ' + (show ? 'fa-eye-slash' : 'fa-eye');
}
function enterDashboard(name, isMaster, role){
  state.operator = name; state.role = role || '';
  try{ sessionStorage.setItem('hatv_sess', JSON.stringify({ name, isMaster, role, token: state.token })); }catch(e){}
  $('userName').textContent = name;
  $('userAvatar').textContent = (name[0] || 'M').toUpperCase();
  $('userRole').textContent = isMaster ? 'مدير النظام' : 'مشغل';
  $('loginScreen').style.display = 'none';
  $('dashboardScreen').style.display = 'block';
  $('loginPassword').value = '';
  const limited = !isMaster && role === 'قنوات فقط';
  document.querySelectorAll('.nav-item').forEach(n => {
    const sec = n.dataset.sec;
    n.hidden = (sec === 'operators' && !isMaster) || (limited && ['generator','activecodes','notifications','audit','appconfig','renewals','reports','analytics','subscriptions'].includes(sec));
  });
  $('chDeleteAll').hidden = !isMaster;
  switchSection('dashboard');
  loadAll();
  startAutoRefresh();
}
async function handleLogin(e){
  e.preventDefault();
  const u = $('loginUsername').value.trim();
  const p = $('loginPassword').value.trim();
  const btn = $('loginBtn'); setBusy(btn, true);
  try{
    const json = await api('/operator-login','POST',{ name:u, password:p });
    if(json.success){ state.token = json.token; const role = json.role || (json.data && json.data.role) || ''; enterDashboard(json.name || u, role === 'master', role); }
    else toast(json.message || 'بيانات الدخول غير صحيحة', 'err');
  }catch(err){ toast('تعذّر الاتصال بالسيرفر', 'err'); }
  finally{ setBusy(btn, false); }
}
let refreshTimer = null;
function startAutoRefresh(){
  clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    fetchStats();
    const act = document.querySelector('.section.active');
    if(act && act.id === 'activecodes') fetchCodesManagement();
    if(act && act.id === 'dashboard'){ fetchLive(); fetchAuditLogs(); }
  }, 30000);
}
function doLogout(){
  state.token = null;
  try{ sessionStorage.removeItem('hatv_sess'); }catch(e){}
  clearInterval(refreshTimer);
  $('dashboardScreen').style.display = 'none';
  $('loginScreen').style.display = 'flex';
  $('loginUsername').value = ''; $('loginPassword').value = '';
  toggleSidebar(false);
}

/* ---------- Navigation ---------- */
function toggleSidebar(open){
  $('sidebar').classList.toggle('open', open);
  $('overlay').classList.toggle('show', open);
}
function switchSection(id){
  document.querySelectorAll('.section').forEach(s => s.classList.toggle('active', s.id === id));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.sec === id));
  $('pageTitle').textContent = SECTIONS[id][0];
  $('pageCrumb').textContent = SECTIONS[id][1];
  toggleSidebar(false);
  window.scrollTo({top:0});
  if(id==='dashboard') { fetchStats(); fetchAuditLogs(); fetchLive(); }
  if(id==='appconfig'){ fetchAppConfig(); enrichStatus(); }
  if(id==='bouquetmaker'){ bqLoadSaved(); bqTabsUi(); }
  if(id==='renewals') ensureCodes().then(renderRenewals);
  if(id==='duplicates') runDupScan();
  if(id==='reports') fetchReports();
  if(id==='analytics'){ fetchAnalytics(); fetchWatchStats(); }
  if(id==='generator' || id==='subscriptions') fetchPlans();
  if(id==='audit') fetchAuditLogs();
  if(id==='matches') fetchMatches();
  if(id==='notifications') fetchNotifications();
  if(id==='operators') fetchOperators();
}
document.querySelectorAll('.nav-item').forEach(n => n.addEventListener('click', () => switchSection(n.dataset.sec)));
$('codeTabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if(!b) return;
  state.tab = b.dataset.tab;
  document.querySelectorAll('#codeTabs .tab').forEach(t => t.classList.toggle('active', t === b));
  renderCodesTable();
});

async function checkServerVersion(){
  try{ await api('/admin/health-version'); $('srvOutdated').hidden = true; }
  catch(e){ if(String(e.message).indexOf('404') > -1) $('srvOutdated').hidden = false; }
}
function loadAll(manual){
  checkServerVersion();
  Promise.all([fetchStats(), fetchChannels(), fetchCategories(), fetchCodesManagement(), fetchMatches(), fetchOperators(), fetchAuditLogs()].map(function(p){return Promise.resolve(p).catch(function(){})}))
    .then(()=>{ if(manual) toast('تم تحديث البيانات','info'); });
}

/* ---------- Stats ---------- */
async function fetchStats(){
  try{
    const json = await api('/stats');
    if(json.success){
      $('statChannels').textContent = json.data.total_channels;
      $('statActiveCodes').textContent = json.data.active_codes;
      $('statBlockedCodes').textContent = json.data.blocked_codes;
      $('statStreams').textContent = json.data.active_streams;
      setServerStatus(true);
    }
  }catch(e){ setServerStatus(false); }
}
function codeKind(c){
  if(c.is_blocked) return 'blocked';
  if(c.status === 'expired') return 'expired';
  return 'active';
}
function updateDonut(){
  const total = state.codes.length;
  const n = { active:0, expired:0, blocked:0 };
  state.codes.forEach(c => n[codeKind(c)]++);
  const bound = state.codes.filter(c => c.used_by_device).length;
  $('lgActive').textContent = n.active; $('lgExpired').textContent = n.expired;
  $('lgBlocked').textContent = n.blocked; $('lgBound').textContent = bound;
  const d = $('donut'); d.dataset.total = total;
  if(!total){ d.style.background = 'conic-gradient(rgba(255,255,255,.07) 0 100%)'; return; }
  const a = n.active/total*100, b = a + n.expired/total*100;
  d.style.background = `conic-gradient(#22c55e 0 ${a}%, #f5b301 ${a}% ${b}%, #ff4d6d ${b}% 100%)`;
}

/* ---------- Channels ---------- */
async function fetchChannels(){
  try{
    const json = await api('/channels?kind=live');
    if(json.success){ state.channels = json.data; $('matchChList').innerHTML = json.data.map(c => '<option value="' + esc(c.name) + '">').join(''); $('navChCount').textContent = state.channels.length; renderChannels(); }
  }catch(e){}
}
const CH_PAGE = 100;
const hk = x => (x && x.id != null) ? 'id:' + x.id : 'n:' + (x && x.name);
const healthOf = ch => state.health['id:' + ch.id] || state.health['n:' + ch.name];
function filteredChannels(){
  const q = $('channelSearchInput').value.trim().toLowerCase();
  const cat = $('channelCatFilter').value, st = $('chStatusFilter').value;
  return state.channels.filter(c =>
    (!cat || (c.category||'عامة') === cat) &&
    (!st || (st === 'untested' ? !healthOf(c) : st === 'online' ? !!(healthOf(c) && healthOf(c).status === 'online') : !!(healthOf(c) && healthOf(c).status !== 'online'))) &&
    (!q || (c.name||'').toLowerCase().includes(q) || (c.primary_url||'').toLowerCase().includes(q)));
}
function pageSlice(list){ return list.slice((state.chPage - 1) * CH_PAGE, state.chPage * CH_PAGE); }
function renderChannels(resetPage){
  if(resetPage === true) state.chPage = 1;
  const list = filteredChannels();
  const pages = Math.max(1, Math.ceil(list.length / CH_PAGE));
  if(state.chPage > pages) state.chPage = pages;
  const tb = $('channelsTable');
  if(!list.length){
    const f = $('channelSearchInput').value.trim() || $('channelCatFilter').value;
    tb.innerHTML = emptyRow(6,'fa-tower-broadcast','لا توجد قنوات', f ? 'لا نتائج مطابقة للبحث.' : 'ابدأ بإضافة قناة أو استيراد ملف M3U.');
    $('chPager').innerHTML = ''; updateBulk(); return;
  }
  tb.innerHTML = pageSlice(list).map(ch => {
    const h = healthOf(ch);
    const badge = !h ? '<span class="badge b-mute">لم يُفحص</span>'
      : h.status === 'online' ? '<span class="badge b-ok">يعمل</span>' : '<span class="badge b-bad" title="'+esc(reasonLabel(h.reason,h.message))+'">منقطع</span>';
    const id = Number(ch.id);
    return `<tr>
      <td><input type="checkbox" ${state.sel.has(id)?'checked':''} onchange="selCh(${id},this.checked)"></td>
      <td>${ch.logo_url ? '<img src="' + esc(ch.logo_url) + '" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:26px;height:26px;object-fit:contain;border-radius:6px;vertical-align:middle;margin-inline-end:8px;background:rgba(127,127,127,.15)" onerror="this.remove()">' : ''}<b>${esc(ch.name)}</b>${ch.status === 'hidden' ? ' <span class="badge b-mute">مخفية</span>' : ''}${ch.failover ? ' <span class="badge b-warn">يعمل بالبديل</span>' : ''}${ch.link_down ? ' <span class="badge b-bad">كل الروابط معطلة</span>' : ''}</td>
      <td><span class="badge b-info">${esc(ch.category || 'عامة')}</span></td>
      <td><div class="url-cell mono" title="${esc(ch.primary_url)}">${esc(ch.primary_url)}</div>${(() => { const n = [1,2,3].filter(k => ch['alt_url_' + k]).length; return n ? '<span class="badge b-info">+' + n + ' احتياطي</span>' : ''; })()}</td>
      <td>${badge}</td>
      <td><div class="actions"><button class="btn btn-ghost btn-sm" data-id="${id}" data-name="${esc(ch.name)}" data-url="${esc(ch.primary_url)}" onclick="checkOne(this)"><i class="fa-solid fa-heart-pulse"></i> فحص</button><button class="btn btn-ghost btn-sm" data-url="${esc(ch.primary_url)}" onclick="copyText(this.dataset.url,'تم نسخ الرابط')"><i class="fa-regular fa-copy"></i> نسخ</button><button class="btn btn-ghost btn-sm" onclick="editChannel(${id})"><i class="fa-solid fa-pen"></i> تعديل</button><button class="btn btn-ghost btn-sm" onclick="setChStatus([${id}], '${ch.status === 'hidden' ? 'active' : 'hidden'}')" title="${ch.status === 'hidden' ? 'إظهار' : 'إخفاء عن التطبيق'}"><i class="fa-solid ${ch.status === 'hidden' ? 'fa-eye' : 'fa-eye-slash'}"></i></button><button class="btn btn-danger btn-sm" onclick="deleteChannel(${id})"><i class="fa-solid fa-trash"></i></button></div></td>
    </tr>`;
  }).join('');
  $('chPager').innerHTML = pages > 1
    ? `<button class="btn btn-ghost btn-sm" ${state.chPage<=1?'disabled':''} onclick="goPage(-1)">السابق</button><span class="hint">صفحة ${state.chPage} من ${pages} — ${list.length} قناة</span><button class="btn btn-ghost btn-sm" ${state.chPage>=pages?'disabled':''} onclick="goPage(1)">التالي</button>`
    : '';
  updateBulk();
}
function goPage(d){ state.chPage += d; renderChannels(); window.scrollTo({top:0}); }
function selCh(id, on){ on ? state.sel.add(id) : state.sel.delete(id); updateBulk(); }
function selAllCh(on){ pageSlice(filteredChannels()).forEach(c => on ? state.sel.add(Number(c.id)) : state.sel.delete(Number(c.id))); renderChannels(); }
function updateBulk(){
  const b = $('chBulkDel'); b.hidden = !state.sel.size;
  $('chMoveCat').hidden = $('chMoveBtn').hidden = $('chHideBtn').hidden = $('chShowBtn').hidden = !state.sel.size;
  b.innerHTML = '<i class="fa-solid fa-trash"></i> حذف المحدد (' + state.sel.size + ')';
  const page = pageSlice(filteredChannels());
  $('chSelAll').checked = page.length > 0 && page.every(c => state.sel.has(Number(c.id)));
}
function updateChForm(){
  const edit = state.editId != null;
  $('chSubmit').innerHTML = edit ? '<i class="fa-solid fa-floppy-disk"></i> حفظ التعديل' : '<i class="fa-solid fa-plus"></i> إضافة';
  $('chCancel').hidden = !edit;
}
function editChannel(id){
  const ch = state.channels.find(c => Number(c.id) === id); if(!ch) return;
  state.editId = id;
  $('chName').value = ch.name || ''; $('chUrl').value = ch.primary_url || '';
  $('chAlt1').value = ch.alt_url_1 || ''; $('chAlt2').value = ch.alt_url_2 || ''; $('chAlt3').value = ch.alt_url_3 || '';
  if(ch.category) $('chCat').value = ch.category;
  updateChForm(); window.scrollTo({top:0, behavior:'smooth'}); $('chName').focus();
}
const clearAlts = () => { $('chAlt1').value = ''; $('chAlt2').value = ''; $('chAlt3').value = ''; };
function cancelEdit(){ state.editId = null; $('chName').value = ''; $('chUrl').value = ''; clearAlts(); updateChForm(); }
const opErr = e => String(e.message).indexOf('404') > -1 ? 'السيرفر لا يدعم هذه العملية بعد (يلزم إضافة المسار في server.js)' : 'خطأ في الاتصال بالسيرفر';
async function deleteChannel(id){
  if(!await confirmBox('سيتم حذف هذه القناة نهائياً.','حذف قناة')) return;
  try{
    const j = await api('/channels/' + id, 'DELETE', { operator_name: state.operator });
    if(j.success === false) { toast(j.message || 'تعذّر الحذف','err'); return; }
    state.sel.delete(id); toast('تم حذف القناة'); fetchChannels(); fetchStats();
  }catch(e){ toast(opErr(e),'err'); }
}
async function bulkDeleteChannels(ids, title){
  if(!ids.length){ toast('لا توجد قنوات مطابقة','warn'); return; }
  if(!await confirmBox('سيتم حذف ' + ids.length + ' قناة نهائياً.', title)) return;
  let ok = 0, fail = 0, last = null;
  for(let i = 0; i < ids.length; i += 5){
    await Promise.all(ids.slice(i, i + 5).map(async id => {
      try{ const j = await api('/channels/' + id, 'DELETE', { operator_name: state.operator }); j.success === false ? fail++ : ok++; }
      catch(e){ fail++; last = e; }
    }));
  }
  state.sel.clear();
  toast('تم حذف ' + ok + ' قناة' + (fail ? ' — فشل ' + fail + (last ? ' (' + opErr(last) + ')' : '') : ''), fail ? 'warn' : 'ok');
  fetchChannels(); fetchStats();
}
async function fetchLogos(){
  if(!await confirmBox('سيبحث السيرفر عن شعارات القنوات التي بلا شعار في قاعدة iptv-org العامة ويحفظ ما يجده. قد يستغرق دقيقة أو أكثر.','جلب الشعارات')) return;
  toast('جارٍ البحث عن الشعارات…','info');
  try{
    const j = await api('/admin/fetch-logos','POST',{ overwrite:false, operator_name: state.operator }, 150000);
    if(j.success){ toast('وُجد شعار لـ ' + j.matched + ' من ' + j.checked + ' قناة' + (j.updated !== j.matched ? ' (حُفظ ' + j.updated + ')' : ''), j.matched ? 'ok' : 'warn'); fetchChannels(); }
    else toast(j.message || 'تعذّر الجلب','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function moveSelected(){
  const cat = $('chMoveCat').value, ids = [...state.sel];
  if(!ids.length || !cat) return;
  if(!await confirmBox('سيتم نقل ' + ids.length + ' قناة إلى التصنيف: ' + cat, 'نقل قنوات')) return;
  try{
    const j = await api('/channels/bulk-category','POST',{ ids, category: cat, operator_name: state.operator });
    if(j.success){ toast('تم نقل ' + (j.updated != null ? j.updated : ids.length) + ' قناة'); state.sel.clear(); fetchChannels(); }
    else toast(j.message || 'تعذّر النقل','err');
  }catch(e){ toast(opErr(e),'err'); }
}
function exportM3U(all){
  const list = Array.isArray(all) ? all : filteredChannels();
  if(!list.length){ toast('لا توجد قنوات للتصدير','warn'); return; }
  const a = v => String(v == null ? '' : v).replace(/"/g,"'").replace(/[\r\n]/g,' ');
  const txt = '#EXTM3U\n' + list.map(c =>
    '#EXTINF:-1' + (c.tvg_id ? ' tvg-id="' + a(c.tvg_id) + '"' : '') + (c.logo_url ? ' tvg-logo="' + a(c.logo_url) + '"' : '') +
    ' group-title="' + a(c.category || 'عامة') + '",' + a(c.name).replace(/,/g,' ') + '\n' + String(c.primary_url || '').trim()).join('\n') + '\n';
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([txt], { type:'audio/x-mpegurl;charset=utf-8' }));
  link.download = 'channels-' + new Date().toISOString().slice(0,10) + '.m3u'; link.click(); URL.revokeObjectURL(link.href);
}
async function deleteAllChannels(){
  if(!state.channels.length){ toast('لا توجد قنوات لحذفها','warn'); return; }
  const v = await formBox('حذف كل القنوات', [{ label: 'سيتم حذف ' + state.channels.length + ' قناة نهائياً، وتُنزَّل نسخة M3U تلقائياً قبل الحذف. اكتب «حذف الكل» للتأكيد', value: '' }], 'حذف نهائي');
  if(!v) return;
  if(v[0].trim() !== 'حذف الكل'){ toast('عبارة التأكيد غير صحيحة، لم يُحذف شيء','warn'); return; }
  exportM3U(state.channels.slice());
  try{
    const j = await api('/channels/delete-all','POST',{ confirm_text: 'حذف الكل', operator_name: state.operator });
    if(j.success){ toast('تم حذف ' + (j.deleted != null ? j.deleted + ' ' : '') + 'قناة'); state.sel.clear(); state.health = {}; fetchChannels(); fetchStats(); }
    else toast(j.message || 'تعذّر الحذف','err');
  }catch(e){ toast(opErr(e),'err'); }
}
function deleteSelected(){ bulkDeleteChannels([...state.sel], 'حذف القنوات المحددة'); }
function deleteOffline(){
  bulkDeleteChannels(state.channels.filter(c => { const h = healthOf(c); return h && h.status !== 'online'; }).map(c => Number(c.id)), 'حذف القنوات المنقطعة');
}
async function addChannel(e){
  e.preventDefault();
  const btn = $('chSubmit'); setBusy(btn, true);
  const editing = state.editId;
  const payload = { name:$('chName').value.trim(), category:$('chCat').value, primary_url:$('chUrl').value.trim(), operator_name:state.operator,
    alt_url_1:$('chAlt1').value.trim(), alt_url_2:$('chAlt2').value.trim(), alt_url_3:$('chAlt3').value.trim() };
  try{
    const json = editing != null ? await api('/channels/' + editing, 'PUT', payload) : await api('/channels','POST', payload);
    if(json.success !== false){
      toast(editing != null ? 'تم حفظ التعديل' : 'تمت إضافة القناة بنجاح');
      state.editId = null; $('chName').value=''; $('chUrl').value=''; clearAlts(); fetchChannels(); fetchStats();
    } else toast(json.message || 'تعذّرت العملية','err');
  }catch(err){ toast(editing != null ? opErr(err) : 'خطأ في الاتصال بالسيرفر','err'); }
  finally{ setBusy(btn, false); updateChForm(); }
}

/* ---------- M3U ---------- */
function parseM3U(text){
  const out = []; let cur = null;
  text.split(/\r?\n/).forEach(raw => {
    const line = raw.trim(); if(!line) return;
    if(line.startsWith('#EXTINF:')){
      const name = line.slice(line.lastIndexOf(',')+1).trim();
      const g = line.match(/group-title="([^"]*)"/i);
      const lg = line.match(/tvg-logo="([^"]*)"/i), ti = line.match(/tvg-id="([^"]*)"/i);
      cur = { name: name || 'قناة غير محددة', group: g ? g[1].trim() : '', logo: lg ? lg[1].trim() : '', tvg: ti ? ti[1].trim() : '' };
    } else if(!line.startsWith('#')){
      out.push({ name: cur ? cur.name : 'قناة غير محددة', group: cur ? cur.group : '', logo: cur ? cur.logo : '', tvg: cur ? cur.tvg : '', url: line });
      cur = null;
    }
  });
  return out;
}
const normKey = n => String(n || '').toLowerCase().replace(/[\[\(].*?[\]\)]/g, ' ')
  .replace(/\b(fhd|uhd|hd|sd|4k|hevc|h265|h264)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, '');
function matchChannels(items){
  const byTvg = new Map(), byName = new Map();
  state.channels.forEach(c => {
    if(c.tvg_id){ const k = String(c.tvg_id).toLowerCase(); byTvg.set(k, (byTvg.get(k) || []).concat(c)); }
    const n = normKey(c.name); if(n) byName.set(n, (byName.get(n) || []).concat(c));
  });
  const used = new Set(), pairs = [], unmatched = [];
  items.forEach(it => {
    const list = (it.tvg && byTvg.get(String(it.tvg).toLowerCase())) || byName.get(normKey(it.name));
    if(!list){ unmatched.push(it); return; }
    list.filter(c => !used.has(c.id)).forEach(c => { used.add(c.id); pairs.push({ ch: c, it }); });
  });
  return { pairs, unmatched };
}
const readFileText = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || '')); r.onerror = () => rej(r.error); r.readAsText(f); });
async function loadBackupFiles(){
  const out = [];
  for(const slot of [1, 2, 3]){
    const f = $('bkFile' + slot).files[0]; if(!f) continue;
    out.push({ slot, name: f.name, items: parseM3U(await readFileText(f)) });
  }
  return out;
}
async function previewBackups(){
  const files = await loadBackupFiles();
  $('bkPreview').innerHTML = files.map(f => { const m = matchChannels(f.items);
    return '<div>احتياطي ' + f.slot + ' (' + esc(f.name) + '): <b>' + f.items.length + '</b> قناة — مطابقة <b>' + m.pairs.length + '</b> · غير مطابقة <b>' + m.unmatched.length + '</b></div>'; }).join('');
}
async function importBackups(){
  const files = await loadBackupFiles();
  if(!files.length){ toast('اختر ملفاً واحداً على الأقل','warn'); return; }
  if(!state.channels.length){ toast('لا توجد قنوات حالية. استورد القائمة الأساسية أولاً','warn'); return; }
  const plan = files.map(f => {
    const m = matchChannels(f.items), col = 'alt_url_' + f.slot;
    const todo = m.pairs.filter(p => { const u = p.it.url.trim(); return u !== String(p.ch.primary_url || '').trim() && u !== String(p.ch[col] || '').trim(); });
    return { ...f, todo, unmatched: m.unmatched };
  });
  const total = plan.reduce((t, p) => t + p.todo.length, 0);
  if(!total){ toast('لا توجد روابط جديدة لحفظها (كلها مطابقة لما هو محفوظ أو غير مطابقة)','warn'); return; }
  if(!await confirmBox(plan.map(p => 'احتياطي ' + p.slot + ': ' + p.todo.length + ' رابط').join(' — ') + '. سيُستبدل الرابط الاحتياطي الحالي في كل خانة.', 'رفع القوائم الاحتياطية')) return;
  const btn = $('bkBtn'); setBusy(btn, true);
  const bar = $('bkProgress'); bar.classList.add('show');
  let ok = 0, fail = 0, done = 0, stop = false;
  for(const p of plan){
    for(let i = 0; i < p.todo.length && !stop; i += 100){
      const chunk = p.todo.slice(i, i + 100);
      try{
        const j = await api('/channels/bulk-alt','POST',{ slot: p.slot, items: chunk.map(x => ({ id: x.ch.id, url: x.it.url.trim() })), operator_name: state.operator });
        if(j.success){ ok += j.updated || 0; fail += j.failed || 0; } else fail += chunk.length;
      }catch(e){
        fail += chunk.length;
        if(String(e.message).indexOf('404') > -1){ toast('السيرفر لم يُحدَّث بعد (مسار الروابط الاحتياطية)','err'); stop = true; }
      }
      done += chunk.length; bar.firstElementChild.style.width = (done / total * 100) + '%';
    }
  }
  setBusy(btn, false);
  setTimeout(() => { bar.classList.remove('show'); bar.firstElementChild.style.width = '0'; }, 800);
  toast('تم حفظ ' + ok + ' رابط احتياطي' + (fail ? ' — فشل ' + fail : ''), fail ? 'warn' : 'ok');
  $('bkPreview').innerHTML = plan.map(p => '<div>احتياطي ' + p.slot + ': حُفظ ' + p.todo.length + ' · غير مطابقة ' + p.unmatched.length +
    (p.unmatched.length ? ' — ' + p.unmatched.slice(0, 8).map(u => esc(u.name)).join('، ') + (p.unmatched.length > 8 ? '…' : '') : '') + '</div>').join('');
  [1, 2, 3].forEach(n => $('bkFile' + n).value = '');
  fetchChannels();
}

// فحص القنوات من صفحة القنوات: المحددة إن وُجد تحديد، وإلا المعروضة حسب البحث والتصنيف
let chCheckRun = null;
async function checkChannelsHere(){
  const btn = $('chCheckAll');
  if(chCheckRun){ chCheckRun.cancel = true; return; }
  const picked = state.channels.filter(c => state.sel.has(Number(c.id)));
  const targets = picked.length ? picked : filteredChannels();
  if(!targets.length){ toast('لا توجد قنوات للفحص','warn'); return; }
  if(targets.length > 150 && !await confirmBox('سيتم فحص ' + targets.length + ' قناة، وقد يستغرق ذلك عدة دقائق.', 'فحص القنوات')) return;
  const run = chCheckRun = { cancel: false };
  const queue = [...targets];
  let done = 0, on = 0, off = 0, err = 0;
  const label = () => { btn.innerHTML = '<i class="fa-solid fa-stop"></i> إيقاف (' + done + '/' + targets.length + ')'; };
  label();
  const worker = async () => {
    while(queue.length && !run.cancel){
      const ch = queue.shift();
      try{
        const j = await api('/admin/check-stream','POST',{ id: ch.id, name: ch.name, url: ch.primary_url, operator_name: state.operator });
        if(j.success && j.data){
          const d = j.data;
          state.health['id:' + ch.id] = { status:d.status, ms:d.response_time_ms, reason:d.reason, message:d.message, http:d.http_status };
          d.status === 'online' ? on++ : off++;
        } else err++;
      }catch(e){
        err++;
        if(String(e.message).indexOf('404') > -1){ run.cancel = true; toast('السيرفر لم يُحدَّث بملف الفحص (health-check.js)','err'); }
      }
      done++; label();
      if(done % 10 === 0) renderChannels();
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  chCheckRun = null;
  btn.innerHTML = '<i class="fa-solid fa-heart-pulse"></i> فحص القنوات';
  renderChannels();
  toast((run.cancel ? 'أُوقف الفحص' : 'اكتمل الفحص') + ': ' + on + ' تعمل / ' + off + ' منقطعة' + (err ? ' / ' + err + ' تعذّر فحصها' : ''), off || err ? 'warn' : 'ok');
}

async function ensureCodes(){ if(!state.codes.length) await fetchCodesManagement(); }

/* ---------- للتجديد ---------- */
function renewalList(){
  const days = parseInt($('renDays').value) || 7, withExp = $('renExpired').checked, now = Date.now();
  return state.codes.filter(c => {
    if(c.is_blocked || !c.expires_at) return false;
    const left = (new Date(c.expires_at) - now) / 864e5;
    return (left >= 0 && left <= days) || (withExp && left < 0 && left >= -30);
  }).sort((a, b) => new Date(a.expires_at) - new Date(b.expires_at));
}
function renderRenewals(){
  const tb = $('renewalsTable'); if(!tb) return;
  const list = renewalList();
  tb.innerHTML = list.length ? list.map(c => {
    const d = daysLeft(c), gone = new Date(c.expires_at) < Date.now(), id = Number(c.id);
    return `<tr>
      <td>${c.customer_name ? '<b>' + esc(c.customer_name) + '</b>' : '<span class="hint">—</span>'}${c.note ? '<div class="hint">' + esc(c.note) + '</div>' : ''}</td>
      <td>${c.customer_phone ? '<code>' + esc(c.customer_phone) + '</code>' : '<span class="hint">—</span>'}</td>
      <td>${fmtDate(c.expires_at, true)} <span class="badge ${gone ? 'b-bad' : d <= 3 ? 'b-warn' : 'b-info'}">${gone ? 'منتهٍ' : 'بعد ' + d + ' يوم'}</span></td>
      <td><code>${esc(c.code)}</code></td>
      <td><div class="actions">${c.customer_phone ? '<a class="btn btn-sm btn-ok" target="_blank" rel="noopener" href="' + esc(waLink(c)) + '"><i class="fa-brands fa-whatsapp"></i> واتساب</a>' : ''}<button class="btn btn-sm btn-ok" onclick="extendCode(${id})"><i class="fa-solid fa-calendar-plus"></i> تمديد</button></div></td>
    </tr>`;
  }).join('') : emptyRow(5, 'fa-bell', 'لا يوجد عملاء للتجديد', 'لا اشتراكات تنتهي في هذه المدة.');
}
function copyRenewalPhones(){
  const phones = renewalList().filter(c => c.customer_phone).map(c => '+' + waPhone(c));
  if(!phones.length){ toast('لا توجد أرقام لنسخها','warn'); return; }
  copyText(phones.join('\n'), 'تم نسخ ' + phones.length + ' رقم');
}

/* ---------- كاشف التكرار ---------- */
function findDupes(){
  const parent = new Map();
  const find = x => { while(parent.get(x) !== x){ parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  state.channels.forEach(c => parent.set(c.id, c.id));
  const byKey = new Map();
  state.channels.forEach(c => {
    [('u:' + String(c.primary_url || '').trim().toLowerCase()), ('n:' + normKey(c.name))].forEach(k => {
      if(k.length < 3) return;
      if(byKey.has(k)) parent.set(find(c.id), find(byKey.get(k))); else byKey.set(k, c.id);
    });
  });
  const comps = new Map();
  state.channels.forEach(c => { const rt = find(c.id); if(!comps.has(rt)) comps.set(rt, []); comps.get(rt).push(c); });
  return [...comps.values()].filter(g => g.length > 1);
}
function dupPlan(group){
  const score = c => [1,2,3].filter(k => c['alt_url_' + k]).length * 10 + (c.logo_url ? 1 : 0);
  const sorted = [...group].sort((a, b) => score(b) - score(a) || Number(a.id) - Number(b.id));
  const keeper = sorted[0], others = sorted.slice(1);
  const have = new Set([keeper.primary_url, keeper.alt_url_1, keeper.alt_url_2, keeper.alt_url_3].filter(Boolean).map(u => String(u).trim()));
  const free = [1,2,3].filter(k => !keeper['alt_url_' + k]);
  const extra = [];
  others.forEach(o => [o.primary_url, o.alt_url_1, o.alt_url_2, o.alt_url_3].forEach(u => {
    u = String(u || '').trim(); if(u && !have.has(u)){ have.add(u); extra.push(u); }
  }));
  const assign = {}; free.forEach((k, i) => { if(extra[i]) assign['alt_url_' + k] = extra[i]; });
  return { keeper, others, assign, moved: Object.keys(assign).length, dropped: Math.max(0, extra.length - free.length) };
}
async function mergeDupPlan(p){
  if(p.moved){
    const k = p.keeper;
    const j = await api('/channels/' + k.id,'PUT',{ name: k.name, category: k.category, primary_url: k.primary_url, operator_name: state.operator, ...p.assign });
    if(j.success === false) throw new Error(j.message || 'فشل تحديث القناة المحتفظ بها');
  }
  for(const o of p.others){
    const j = await api('/channels/' + o.id,'DELETE',{ operator_name: state.operator });
    if(j.success === false) throw new Error(j.message || 'فشل الحذف');
  }
}
function runDupScan(){
  state.dups = findDupes().map(dupPlan);
  $('dupCount').textContent = state.dups.length ? state.dups.length + ' مجموعة مكررة' : '';
  $('dupMergeAll').hidden = !state.dups.length;
  $('dupList').innerHTML = state.dups.length ? state.dups.map((p, i) => `<div class="card" style="margin-top:12px">
      <div><b>${esc(p.keeper.name)}</b> <span class="badge b-info">${p.others.length + 1} نسخ</span></div>
      <div class="table-wrap"><table><tbody>${[p.keeper, ...p.others].map((c, j) => `<tr><td>${j === 0 ? '<span class="badge b-ok">تبقى</span>' : '<span class="badge b-mute">تُحذف</span>'}</td><td>${esc(c.name)}</td><td><span class="badge b-info">${esc(c.category || 'عامة')}</span></td><td><div class="url-cell mono" title="${esc(c.primary_url)}">${esc(c.primary_url)}</div></td></tr>`).join('')}</tbody></table></div>
      <div class="hint">${p.moved ? 'سيُنقل ' + p.moved + ' رابط إلى الاحتياطي. ' : ''}${p.dropped ? 'يُتجاهل ' + p.dropped + ' رابط لعدم وجود خانة فارغة. ' : ''}</div>
      <div style="margin-top:8px"><button class="btn btn-primary btn-sm" onclick="mergeDup(${i})"><i class="fa-solid fa-object-group"></i> دمج هذه المجموعة</button></div>
    </div>`).join('') : '<div class="empty"><i class="fa-solid fa-circle-check"></i><b>لا توجد قنوات مكررة</b></div>';
}
async function mergeDup(i){
  const p = state.dups[i]; if(!p) return;
  if(!await confirmBox('سيتم الإبقاء على «' + p.keeper.name + '» وحذف ' + p.others.length + ' نسخة.','دمج قنوات مكررة')) return;
  try{ await mergeDupPlan(p); toast('تم الدمج'); await fetchChannels(); runDupScan(); fetchStats(); }
  catch(e){ toast(e.message || 'فشل الدمج','err'); }
}
async function mergeAllDups(){
  const plans = state.dups || []; if(!plans.length) return;
  if(!await confirmBox('سيتم دمج ' + plans.length + ' مجموعة وحذف ' + plans.reduce((t, p) => t + p.others.length, 0) + ' قناة مكررة. تنزيل نسخة M3U قبل ذلك مفيد.','دمج كل المكرر')) return;
  let ok = 0, fail = 0;
  for(const p of plans){ try{ await mergeDupPlan(p); ok++; }catch(e){ fail++; } }
  toast('تم دمج ' + ok + ' مجموعة' + (fail ? ' — فشل ' + fail : ''), fail ? 'warn' : 'ok');
  await fetchChannels(); runDupScan(); fetchStats();
}

/* ---------- إخفاء/إظهار القنوات ---------- */
async function setChStatus(ids, status){
  if(!ids.length) return;
  try{
    const j = await api('/channels/set-status','POST',{ ids, status, operator_name: state.operator });
    if(j.success){ toast(status === 'hidden' ? 'تم إخفاء ' + ids.length + ' قناة عن التطبيق' : 'تم إظهار ' + ids.length + ' قناة'); state.sel.clear(); fetchChannels(); }
    else toast(j.message || 'تعذّرت العملية','err');
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- بلاغات القنوات ---------- */
async function fetchReports(){
  try{
    const j = await api('/admin/reports');
    if(!j.success) return;
    state.reports = j.data;
    $('reportsTable').innerHTML = j.data.length ? j.data.map((r, i) => `<tr>
      <td><b>${esc(r.channel_name || ('#' + r.channel_id))}</b></td>
      <td><span class="badge ${r.total_24h >= 5 ? 'b-bad' : r.total_24h >= 2 ? 'b-warn' : 'b-info'}">${r.total_24h}</span></td>
      <td>${r.total_7d}</td><td>${fmtDate(r.last_at)}</td><td class="hint">${esc((r.reasons || []).join('، '))}</td>
      <td><div class="actions"><button class="btn btn-sm btn-ghost" onclick="reportAct(${i},'check')"><i class="fa-solid fa-heart-pulse"></i> فحص</button><button class="btn btn-sm btn-ghost" onclick="reportAct(${i},'hide')"><i class="fa-solid fa-eye-slash"></i> إخفاء</button><button class="btn btn-sm btn-ghost" onclick="reportAct(${i},'clear')"><i class="fa-solid fa-broom"></i> مسح</button></div></td>
    </tr>`).join('') : emptyRow(6,'fa-flag','لا توجد بلاغات','لم يُبلّغ أحد عن قناة خلال آخر 7 أيام.');
  }catch(e){}
}
async function reportAct(i, op){
  const r = (state.reports || [])[i]; if(!r) return;
  try{
    if(op === 'clear'){
      const j = await api('/admin/reports/clear','POST',{ channel_id: r.channel_id, channel_name: r.channel_name, operator_name: state.operator });
      j.success ? (toast('تم مسح البلاغات'), fetchReports()) : toast(j.message || 'تعذّرت العملية','err'); return;
    }
    const ch = state.channels.find(c => r.channel_id != null ? Number(c.id) === Number(r.channel_id) : c.name === r.channel_name);
    if(!ch){ toast('القناة غير موجودة (ربما حُذفت)','warn'); return; }
    if(op === 'hide'){ await setChStatus([Number(ch.id)],'hidden'); return; }
    const j = await api('/admin/check-stream','POST',{ id: ch.id, name: ch.name, url: ch.primary_url, operator_name: state.operator });
    if(j.success && j.data){
      state.health['id:' + ch.id] = { status:j.data.status, ms:j.data.response_time_ms, reason:j.data.reason, message:j.data.message, http:j.data.http_status };
      toast(ch.name + ': ' + (j.data.status === 'online' ? 'تعمل الآن' : 'منقطعة'), j.data.status === 'online' ? 'ok' : 'warn'); renderChannels();
    } else toast('تعذّر الفحص','err');
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- الباقات ---------- */
async function fetchPlans(){
  try{
    const j = await api('/admin/plans');
    if(!j.success) return;
    state.plans = j.data;
    const t = $('plansTable');
    if(t) t.innerHTML = j.data.length ? j.data.map(p => `<tr>
      <td><b>${esc(p.name)}</b></td><td>${p.duration_days} يوم</td><td>${p.price}</td><td>${p.max_devices}</td>
      <td>${p.is_active ? '<span class="badge b-ok">مفعّلة</span>' : '<span class="badge b-mute">موقوفة</span>'}</td>
      <td><div class="actions"><button class="btn btn-sm btn-ghost" onclick="editPlan(${Number(p.id)})"><i class="fa-solid fa-pen"></i> تعديل</button><button class="btn btn-sm btn-ghost" onclick="togglePlan(${Number(p.id)})">${p.is_active ? 'إيقاف' : 'تفعيل'}</button><button class="btn btn-sm btn-danger" onclick="deletePlan(${Number(p.id)})"><i class="fa-solid fa-trash"></i></button></div></td>
    </tr>`).join('') : emptyRow(6,'fa-box-open','لا توجد باقات','أضف باقتك الأولى من الأعلى.');
    const sel = $('genPlan'), keep = sel.value;
    sel.innerHTML = '<option value="">— بدون باقة —</option>' + j.data.filter(p => p.is_active).map(p => `<option value="${Number(p.id)}">${esc(p.name)} — ${p.duration_days} يوم · ${p.price}</option>`).join('');
    sel.value = keep;
  }catch(e){}
}
function applyPlan(){
  const p = (state.plans || []).find(x => String(x.id) === $('genPlan').value); if(!p) return;
  const dur = $('genDuration');
  if(![...dur.options].some(o => o.value === String(p.duration_days))){ const o = document.createElement('option'); o.value = p.duration_days; o.textContent = p.duration_days + ' يوم'; dur.appendChild(o); }
  dur.value = String(p.duration_days); $('genDevices').value = p.max_devices; $('genAmount').value = p.price;
}
async function addPlan(){
  const body = { name: $('plName').value.trim(), duration_days: $('plDays').value, price: $('plPrice').value, max_devices: $('plDev').value, operator_name: state.operator };
  if(!body.name){ toast('اكتب اسم الباقة','warn'); return; }
  try{
    const j = await api('/admin/plans','POST',body);
    if(j.success){ toast('تمت إضافة الباقة'); $('plName').value = ''; fetchPlans(); } else toast(j.message || 'تعذّرت الإضافة (تأكد من تنفيذ SQL)','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function editPlan(id){
  const p = (state.plans || []).find(x => Number(x.id) === id); if(!p) return;
  const v = await formBox('تعديل الباقة', [
    { label:'الاسم', value:p.name }, { label:'المدة (أيام)', type:'number', value:p.duration_days },
    { label:'السعر', type:'number', value:p.price }, { label:'عدد الأجهزة', type:'number', value:p.max_devices }]);
  if(!v) return;
  try{
    const j = await api('/admin/plans/' + id,'PUT',{ name:v[0], duration_days:v[1], price:v[2], max_devices:v[3], is_active:p.is_active, operator_name: state.operator });
    j.success ? (toast('تم الحفظ'), fetchPlans()) : toast(j.message || 'تعذّر الحفظ','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function togglePlan(id){
  const p = (state.plans || []).find(x => Number(x.id) === id); if(!p) return;
  try{
    const j = await api('/admin/plans/' + id,'PUT',{ name:p.name, duration_days:p.duration_days, price:p.price, max_devices:p.max_devices, is_active:!p.is_active, operator_name: state.operator });
    j.success ? fetchPlans() : toast(j.message || 'تعذّرت العملية','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function deletePlan(id){
  if(!await confirmBox('سيتم حذف هذه الباقة. الأكواد المولّدة بها لا تتأثر.','حذف باقة')) return;
  try{
    const j = await api('/admin/plans/' + id,'DELETE',{ operator_name: state.operator });
    j.success !== false ? (toast('تم حذف الباقة'), fetchPlans()) : toast(j.message || 'تعذّر الحذف','err');
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- التقارير ---------- */
async function fetchAnalytics(){
  try{
    const j = await api('/admin/analytics');
    if(!j.success){ $('anaBody').innerHTML = '<div class="empty">' + esc(j.message || 'تعذّر الجلب') + '</div>'; return; }
    const rows = j.data, tot = r => r.revenue_new + r.revenue_renew;
    const mx = f => Math.max(1, ...rows.map(f));
    const block = (title, f, color) => '<h4 style="margin:18px 0 6px">' + title + '</h4>' + rows.map(r =>
      `<div style="display:flex;align-items:center;gap:10px;margin:6px 0"><span class="hint" style="width:70px">${r.month}</span><div style="flex:1;height:18px;border-radius:6px;background:rgba(127,127,127,.15);overflow:hidden"><div style="width:${f(r) / mx(f) * 100}%;height:100%;background:${color}"></div></div><b style="min-width:70px;text-align:left">${f(r)}</b></div>`).join('');
    $('anaBody').innerHTML = '<div class="hint">إجمالي الدخل في الفترة: <b>' + rows.reduce((t, r) => t + tot(r), 0) + '</b></div>' +
      block('الدخل الشهري (جديد + تجديد)', tot, '#3b82f6') + block('أكواد جديدة', r => r.new_codes, '#10b981') + block('التجديدات (حسب المبالغ المسجّلة)', r => r.renewals, '#f59e0b');
  }catch(e){}
}

/* ---------- أجهزة الكود وسجل الدخول ---------- */
async function devAction(btn, op){
  const code_id = Number(btn.dataset.code), device_id = btn.dataset.dev;
  try{
    if(op === 'block'){
      const blocked = btn.dataset.blocked !== '1';
      const j = await api('/admin/device-block','POST',{ code_id, device_id, blocked, operator_name: state.operator });
      j.success ? toast(blocked ? 'تم حظر الجهاز' : 'تم رفع الحظر') : toast(j.message || 'تعذّرت العملية (تأكد من تنفيذ SQL)','err');
    } else {
      if(!await confirmBox('سيتم إزالة هذا الجهاز من الكود، ويمكن لجهاز آخر أخذ مكانه.','إزالة جهاز')) return;
      const j = await api('/admin/device-remove','POST',{ code_id, device_id, operator_name: state.operator });
      j.success ? toast('تمت إزالة الجهاز') : toast(j.message || 'تعذّرت العملية','err');
    }
    fetchCodesManagement();
  }catch(e){ toast(opErr(e),'err'); }
}
async function showCodeLogins(id){
  const c = state.codes.find(x => Number(x.id) === id);
  try{
    const j = await api('/admin/code-logins/' + id);
    if(!j.success){ toast(j.message || 'تعذّر الجلب (تأكد من تنفيذ SQL)','err'); return; }
    const rows = j.data, devs = new Set(rows.map(r => r.device_id)), ips = new Set(rows.map(r => r.ip).filter(Boolean));
    const wk = Date.now() - 7 * 864e5, ips7 = new Set(rows.filter(r => new Date(r.created_at) >= wk).map(r => r.ip).filter(Boolean));
    const warn = ips7.size >= 4 ? '<div class="badge b-bad" style="margin:8px 0">تنبيه: ' + ips7.size + ' عناوين IP مختلفة خلال 7 أيام، قد يكون الكود مشتركاً (مؤشر فقط، فشبكات الجوال تغيّر العنوان)</div>' : '';
    const html = '<div class="hint">آخر ' + rows.length + ' عملية — أجهزة مختلفة: <b>' + devs.size + '</b> · عناوين IP مختلفة: <b>' + ips.size + '</b></div>' + warn +
      '<div class="table-wrap" style="max-height:320px;overflow:auto"><table><thead><tr><th>الوقت</th><th>الجهاز</th><th>IP</th></tr></thead><tbody>' +
      (rows.map(r => '<tr><td>' + fmtDate(r.created_at) + '</td><td>' + esc(r.device_name || '') + ' <code class="hint">' + esc(r.device_id || '') + '</code></td><td><code>' + esc(r.ip || '') + '</code></td></tr>').join('') || '<tr><td colspan="3">لا يوجد سجل بعد</td></tr>') + '</tbody></table></div>';
    await formBox('سجل الدخول — ' + (c ? c.code : ''), [], 'إغلاق', html);
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- طباعة البطاقات ---------- */
function codesFiltered(){
  const q = $('codeSearch').value.trim().toLowerCase();
  return state.codes.filter(c => (state.tab === 'all' || (state.tab === 'soon' ? isSoon(c) : state.tab === 'trial' ? isTrial(c) : codeKind(c) === state.tab)) &&
    (!q || [c.code, c.customer_name, c.customer_phone, c.device_name, c.used_by_device].some(v => String(v || '').toLowerCase().includes(q))));
}
async function printCards(){
  const v = await formBox('طباعة بطاقات الأكواد', [
    { label:'اسم الخدمة', value:'HA TV' },
    { label:'سطر التعليمات', value:'ادخل الكود في التطبيق لتفعيل اشتراكك' },
    { label:'الأكواد', type:'select', value:'unused', options:[['unused','الأكواد غير المربوطة بجهاز (الجاهزة للبيع)'],['shown','المعروضة حالياً في الجدول']] }], 'طباعة');
  if(!v) return;
  const list = v[2] === 'unused' ? state.codes.filter(c => codeKind(c) === 'active' && !c.used_by_device && !(c.devices || []).length) : codesFiltered();
  if(!list.length){ toast('لا توجد أكواد مطابقة للطباعة','warn'); return; }
  const cards = list.map(c => '<div class="card"><div class="svc">' + esc(v[0]) + '</div><div class="code">' + esc(c.code) + '</div><div class="meta">صالح لمدة ' + (Number(c.duration_days) || 30) + ' يوماً · ' + (c.max_devices || 1) + ' جهاز</div><div class="ins">' + esc(v[1]) + '</div></div>').join('');
  const css = '@page{margin:12mm}body{margin:0;font-family:Arial,sans-serif}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.card{border:2px dashed #444;border-radius:12px;padding:14px;text-align:center;break-inside:avoid}.svc{font-weight:700;font-size:18px}.code{font-family:monospace;font-size:22px;font-weight:700;letter-spacing:1px;margin:12px 0;direction:ltr}.meta{font-size:13px;color:#444}.ins{font-size:12px;margin-top:8px}';
  const doc = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>بطاقات</title><style>' + css + '</style></head><body><div class="grid">' + cards + '</div></body></html>';
  const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0'; document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(doc); f.contentDocument.close();
  setTimeout(() => { try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){ toast('تعذّرت الطباعة من هذا المتصفح','err'); } setTimeout(() => f.remove(), 60000); }, 300);
}
let enrichStop = false;
const ENR_KINDS = [['movie', 'الأفلام'], ['series', 'المسلسلات']];
async function enrichStatus(){
  try{
    const parts = []; let cfg = true, pending = 0;
    for(const [k, label] of ENR_KINDS){
      const j = await api('/admin/enrich-status?kind=' + k);
      if(!j.success){ $('enrichInfo').textContent = j.message || 'تعذّر الجلب'; return null; }
      cfg = cfg && j.tmdb_configured; pending += j.pending;
      parts.push(label + ': <b>' + j.total + '</b> (مُثراة ' + j.enriched + ' — غير موجودة ' + j.notfound + ' — متبقٍ ' + j.pending + ')');
    }
    $('enrichInfo').innerHTML = parts.join(' &nbsp;|&nbsp; ') + (cfg ? '' : ' <span class="badge b-bad">TMDB_TOKEN غير مضبوط</span>');
    return { tmdb_configured: cfg, pending };
  }catch(e){ $('enrichInfo').textContent = 'تعذّر الجلب'; return null; }
}
async function enrichRetry(){
  try{
    let total = 0;
    for(const k of ['movie','series']){
      const j = await api('/admin/enrich-retry','POST',{ kind: k, operator_name: state.operator });
      if(!j.success){ toast(j.message || 'تعذّرت العملية','err'); return; }
      total += j.reset || 0;
    }
    toast(total ? ('أُعيد ' + total + ' عنصراً إلى قائمة الإثراء — اضغط «بدء الإثراء»') : 'لا توجد عناصر «غير موجودة»');
    enrichStatus();
  }catch(e){ toast('تعذّرت العملية','err'); }
}
async function vodFind(){
  const q = $('vodFindQ').value.trim(), box = $('vodFindRes');
  if(q.length < 2){ box.innerHTML = ''; return; }
  box.textContent = 'جارٍ البحث…';
  try{
    const j = await api('/admin/vod/find?q=' + encodeURIComponent(q));
    if(!j.success){ box.textContent = j.message || 'تعذّر البحث'; return; }
    if(!j.data.length){ box.textContent = 'لا نتائج'; return; }
    box.innerHTML = j.data.map(r =>
      '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 0">' +
      '<span style="flex:1;min-width:160px">' + esc(r.name) + ' <small class="hint">(' + (r.kind === 'series' ? 'مسلسل' : 'فيلم') + (r.year ? ' • ' + esc(r.year) : '') + ' • TMDB: ' + (r.tmdb_id == null ? 'لم يُثرَ' : r.tmdb_id === -1 ? 'غير موجود' : esc(r.tmdb_id)) + ')</small></span>' +
      '<input type="number" class="input" id="vodTid' + r.id + '" placeholder="TMDB ID" style="width:120px">' +
      '<button class="btn btn-primary" onclick="vodSetTmdb(' + r.id + ')">ربط</button></div>'
    ).join('');
  }catch(e){ box.textContent = 'تعذّر البحث'; }
}
async function vodSetTmdb(id){
  const tid = parseInt($('vodTid' + id).value, 10);
  if(!(tid > 0)){ toast('أدخل معرّف TMDB صحيحاً','err'); return; }
  try{
    const j = await api('/admin/vod/set-tmdb','POST',{ id, tmdb_id: tid, operator_name: state.operator }, 60000);
    if(!j.success){ toast(j.message || 'تعذّر الربط','err'); return; }
    toast('تم الربط مع: ' + (j.matched || tid)); vodFind(); enrichStatus();
  }catch(e){ toast('تعذّر الربط','err'); }
}
async function enrichRun(){
  const btn = $('enrichBtn');
  if(btn.dataset.run === '1'){ enrichStop = true; return; }
  const st = await enrichStatus(); if(!st) return;
  if(!st.tmdb_configured){ toast('أضف TMDB_TOKEN في Render أولاً','err'); return; }
  if(!st.pending){ toast('كل الأفلام والمسلسلات مُثراة','ok'); return; }
  btn.dataset.run = '1'; enrichStop = false; btn.innerHTML = '<i class="fa-solid fa-stop"></i> إيقاف';
  let done = 0, matched = 0, notfound = 0, errs = 0;
  try{
    for(const [k, label] of ENR_KINDS){
      let remaining = 1;
      while(!enrichStop && remaining > 0){
        const j = await api('/admin/enrich-vod','POST',{ kind: k, limit: 40, operator_name: state.operator }, 120000);
        if(!j.success){ toast(j.message || 'توقف الإثراء','err'); enrichStop = true; break; }
        done += j.processed; matched += j.matched; notfound += j.notfound; errs += j.errors; remaining = j.remaining;
        $('enrichInfo').textContent = label + ' — معالجة ' + done + ' — وُجد ' + matched + ' — غير موجود ' + notfound + (errs ? ' — أخطاء ' + errs : '') + ' — المتبقي ' + remaining;
        if(j.rate_limited) await new Promise(r => setTimeout(r, 4000));
        if(j.matched + j.notfound === 0) break; // لا تقدّم (أخطاء متكررة)
      }
      if(enrichStop) break;
    }
  }catch(e){ toast(opErr(e),'err'); }
  btn.dataset.run = '0'; btn.innerHTML = '<i class="fa-solid fa-wand-magic-sparkles"></i> بدء الإثراء';
  toast(enrichStop ? 'أُوقف الإثراء' : 'انتهت الدفعات'); enrichStatus();
}
async function testTelegram(){
  try{ const j = await api('/admin/test-telegram','POST',{ operator_name: state.operator }); toast(j.message || (j.success ? 'تم' : 'فشل'), j.success ? 'ok' : 'err'); }
  catch(e){ toast(opErr(e),'err'); }
}

function dedupeM3U(items){
  const seen = new Set(state.channels.map(c => (c.primary_url || '').trim()));
  return items.filter(it => { if(seen.has(it.url)) return false; seen.add(it.url); return true; });
}
function handleFileSelect(ev){
  const f = ev.target.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = e => { $('m3uTextContent').value = e.target.result; previewM3U(); };
  r.readAsText(f);
}
// إنشاء القنوات دفعات (500 في الطلب الواحد) مع رجوع للإنشاء المفرد إن كان السيرفر قديماً
async function createChannels(rows, onProgress){
  const res = { ok: 0, fail: 0 }; let done = 0, bulk = true;
  const tick = n => { done += n; if(onProgress) onProgress(done); };
  for(let i = 0; i < rows.length; i += 500){
    const chunk = rows.slice(i, i + 500);
    if(bulk){
      try{
        const j = await api('/channels/bulk','POST',{ items: chunk, operator_name: state.operator }, 120000);
        const n = j.success ? (j.created || 0) : 0;
        res.ok += n; res.fail += chunk.length - n; tick(chunk.length);
        if(!j.success) toast(j.message || 'فشل رفع دفعة من القنوات','err');
        continue;
      }catch(e){
        if(String(e.message).indexOf('404') < 0){ res.fail += chunk.length; tick(chunk.length); continue; }
        bulk = false; // سيرفر قديم بلا المسار الجماعي
      }
    }
    for(let k = 0; k < chunk.length; k += 5){
      await Promise.all(chunk.slice(k, k + 5).map(async it => {
        try{ const j = await api('/channels','POST',{ ...it, operator_name: state.operator }); j.success ? res.ok++ : res.fail++; }
        catch(e){ res.fail++; }
        tick(1);
      }));
    }
  }
  return res;
}
const normCat = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 60);
const DEF_CAT = 'عامة (M3U)';
// ينشئ التصنيفات الناقصة ويُرجع خريطة الاسم -> الاسم المعتمد
async function ensureCats(names){
  let map = {};
  try{
    const cj = await api('/categories/bulk','POST',{ names, operator_name: state.operator });
    if(cj.success){ map = cj.map || {}; if(cj.created && cj.created.length) toast('تم إنشاء ' + cj.created.length + ' تصنيف جديد'); }
  }catch(e){
    for(const n of names){
      if(!(state.cats || []).some(c => String(c).toLowerCase() === n.toLowerCase())){
        try{ await api('/categories','POST',{ name: n, operator_name: state.operator }); }catch(_){}
      }
    }
  }
  return map;
}
function previewM3U(){
  const items = parseM3U($('m3uTextContent').value);
  if(!items.length){ $('m3uPreview').innerHTML = ''; return; }
  const useGroup = $('m3uUseGroup').checked, counts = {};
  items.forEach(i => { const k = (useGroup && normCat(i.group)) ? normCat(i.group) : DEF_CAT; counts[k] = (counts[k] || 0) + 1; });
  const have = new Set((state.cats || []).map(c => String(c).toLowerCase()));
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const fresh = entries.filter(([k]) => !have.has(k.toLowerCase())).length;
  $('m3uPreview').innerHTML = `<i class="fa-solid fa-circle-info"></i> تم العثور على <b>${items.length}</b> قناة في <b>${entries.length}</b> تصنيف${fresh ? ' — <b>' + fresh + '</b> منها جديد وسيُنشأ تلقائياً' : ''}.` +
    '<div class="cat-chips" style="margin-top:8px">' + entries.slice(0, 30).map(([k, v]) =>
      `<span class="cat-chip">${esc(k)} · ${v}${have.has(k.toLowerCase()) ? '' : ' <span class="badge b-ok">جديد</span>'}</span>`).join('') + '</div>' +
    (entries.length > 30 ? '<div>…و' + (entries.length - 30) + ' تصنيفاً آخر</div>' : '');
}
async function importM3UData(){
  const all = parseM3U($('m3uTextContent').value), items = dedupeM3U(all), skipped = all.length - items.length;
  if(!items.length){ toast(all.length ? 'كل القنوات موجودة مسبقاً (' + skipped + ')' : 'الصق محتوى M3U صالحاً أو اختر ملفاً أولاً','warn'); return; }
  const useGroup = $('m3uUseGroup').checked;
  const btn = $('m3uBtn'); btn.disabled = true;
  const bar = $('m3uProgress'); bar.classList.add('show');
  // 1) إنشاء التصنيفات الناقصة تلقائياً قبل الاستيراد
  const catOf = it => (useGroup && normCat(it.group)) ? normCat(it.group) : DEF_CAT;
  const wanted = [...new Set(items.map(catOf))];
  let catMap = {};
  try{
    const cj = await api('/categories/bulk','POST',{ names: wanted, operator_name: state.operator });
    if(cj.success){ catMap = cj.map || {}; if(cj.created && cj.created.length) toast('تم إنشاء ' + cj.created.length + ' تصنيف جديد'); }
  }catch(e){
    // احتياط: سيرفر قديم بلا المسار الجماعي، فننشئ الناقص واحداً واحداً
    for(const n of wanted){
      if(!(state.cats || []).some(c => String(c).toLowerCase() === n.toLowerCase())){
        try{ await api('/categories','POST',{ name: n, operator_name: state.operator }); }catch(_){}
      }
    }
  }
  const kind1 = $('m3uKind') ? $('m3uKind').value : 'live';
  const rows1 = items.map(it => ({ name: it.name, category: catMap[catOf(it)] || catOf(it), primary_url: it.url, logo_url: it.logo, tvg_id: it.tvg, kind: kind1 }));
  const r1 = await createChannels(rows1, d => { bar.firstElementChild.style.width = (d / items.length * 100) + '%'; });
  const ok = r1.ok, fail = r1.fail;
  btn.disabled = false;
  setTimeout(()=>{ bar.classList.remove('show'); bar.firstElementChild.style.width='0'; }, 800);
  toast(`تم استيراد ${ok} قناة` + (skipped ? ` — تخطي ${skipped} مكرر` : '') + (fail ? ` — فشل ${fail}` : ''), fail ? 'warn' : 'ok');
  if(ok){
    $('m3uTextContent').value=''; $('m3uFile').value=''; $('m3uPreview').innerHTML='';
    fetchChannels(); fetchStats(); fetchCategories(); switchSection('channels');
  }
}

/* ---------- صانع الباقات: Xtream حسب النوع ---------- */
// النوع (live | movie | series) يأتي من واجهة المزوّد التي جاءت منها البيانات، ولا يُستنتج من الأسماء.
const BQ = { source: null, saved: [], mode: 'xtream', tab: 'live', g: { live: null, movie: null, series: null }, m3u: [], m3uKind: 'live', text: '', q: '', running: false, stop: false, syncing: false, syncStop: false };
const BQ_KIND = { live: 'بث مباشر', movie: 'أفلام', series: 'مسلسلات' };
const bqList = () => BQ.mode === 'm3u' ? BQ.m3u : (BQ.g[BQ.tab] || []);

async function bqLoadSaved(){
  try{
    const j = await api('/admin/xtream/sources');
    if(!j.success) return;
    BQ.saved = j.data;
    $('bqSaved').innerHTML = '<option value="">— مزوّد جديد —</option>' + j.data.map(s => '<option value="' + s.id + '">' + esc(s.name || s.host) + ' (' + esc(s.username) + ')</option>').join('');
  }catch(e){}
}
function bqUseSaved(){
  const s = BQ.saved.find(x => String(x.id) === $('bqSaved').value);
  if(!s) return;
  $('bqHost').value = s.host; $('bqUser').value = s.username; $('bqPass').value = '';
  $('bqAccount').textContent = 'مزوّد محفوظ: كلمة المرور محفوظة في السيرفر.';
  BQ.source = s; BQ.mode = 'xtream'; BQ.g = { live: null, movie: null, series: null };
  $('bqCard').hidden = false; bqTab(BQ.tab);
}
async function bqConnect(){
  const host = $('bqHost').value.trim(), username = $('bqUser').value.trim(), password = $('bqPass').value.trim();
  if(!host || !username || !password){ toast('أدخل العنوان واسم المستخدم وكلمة المرور','warn'); return; }
  const btn = $('bqConnectBtn'); setBusy(btn, true);
  try{
    const j = await api('/admin/xtream/connect','POST',{ host, username, password, operator_name: state.operator }, 120000);
    if(!j.success){ toast(j.message || 'تعذّر الاتصال','err'); return; }
    BQ.source = j.source; BQ.mode = 'xtream'; BQ.g = { live: null, movie: null, series: null };
    const a = j.account || {}, exp = Number(a.exp_date);
    $('bqAccount').textContent = 'متصل — الحالة: ' + (a.status || '—') + ' — الاتصالات: ' + (a.active_cons || 0) + '/' + (a.max_connections || '—') + (exp ? ' — ينتهي: ' + new Date(exp * 1000).toLocaleDateString('en-GB') : '');
    $('bqPass').value = ''; bqLoadSaved(); $('bqCard').hidden = false;
    await bqTab('live');
  }catch(e){ toast(opErr(e),'err'); }
  finally{ setBusy(btn, false); }
}
function bqTabsUi(){
  ['live','movie','series'].forEach(k => { $('bqT_' + k).className = 'btn btn-sm ' + (BQ.mode === 'xtream' && BQ.tab === k ? 'btn-primary' : 'btn-ghost'); });
  $('bqFmt').style.display = (BQ.mode === 'xtream' && BQ.tab !== 'live') ? 'none' : '';
}
async function bqTab(k){
  BQ.mode = 'xtream'; BQ.tab = k; bqTabsUi();
  if(!BQ.source){ bqRender(); return; }
  if(BQ.g[k] === null){
    $('bqTable').innerHTML = '<tr><td colspan="5" class="hint">جارٍ جلب باقات ' + BQ_KIND[k] + ' من المزوّد…</td></tr>';
    try{
      const j = await api('/admin/xtream/categories','POST',{ source_id: BQ.source.id, type: k }, 120000);
      if(j.success) BQ.g[k] = j.data.map(c => ({ cid: c.category_id, orig: c.name, name: c.name, selected: false }));
      else { toast(j.message || 'تعذّر جلب الباقات','err'); BQ.g[k] = []; }
    }catch(e){ toast(opErr(e),'err'); BQ.g[k] = []; }
  }
  bqRender();
}
function bqFile(ev){
  const f = ev.target.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = () => { BQ.text = String(r.result || ''); toast('تم تحميل الملف: ' + f.name); };
  r.readAsText(f);
}
async function bqLoadM3U(){
  BQ.m3uKind = $('bqM3uKind').value;
  let text = BQ.text;
  const url = $('bqUrl').value.trim();
  if(!text && !url){ toast('الصق رابط M3U أو اختر ملفاً','warn'); return; }
  try{
    if(!text){
      toast('جاري جلب القائمة…','info');
      const j = await api('/admin/fetch-playlist','POST',{ url }, 150000);
      if(!j.success){ toast(j.message || 'تعذّر جلب القائمة','err'); return; }
      text = (j.data && j.data.content) || '';
      if(j.data && j.data.truncated) toast('القائمة ضخمة وقطعها السيرفر، فقد تنقص بعض المجموعات','warn');
    }
    const items = parseM3U(text);
    if(!items.length){ toast('لا توجد قنوات في القائمة','warn'); return; }
    const by = new Map();
    items.forEach(it => { const k = normCat(it.group) || 'بدون مجموعة'; if(!by.has(k)) by.set(k, []); by.get(k).push(it); });
    BQ.m3u = [...by].map(([name, its]) => ({ cid: null, orig: name, name, selected: false, items: its, count: its.length }));
    BQ.text = ''; $('bqFile').value = '';
    BQ.mode = 'm3u'; $('bqCard').hidden = false; bqTabsUi(); bqRender();
    toast(items.length + ' عنصراً في ' + BQ.m3u.length + ' مجموعة — النوع: ' + BQ_KIND[BQ.m3uKind],'ok');
  }catch(e){ toast(opErr(e),'err'); }
}
function bqRender(){
  const list = bqList(), q = BQ.q.trim().toLowerCase();
  const rows = list.map((g, i) => ({ g, i })).filter(x => !q || x.g.orig.toLowerCase().includes(q) || x.g.name.toLowerCase().includes(q));
  $('bqTable').innerHTML = rows.length ? rows.map(({ g, i }) => `<tr>
    <td><input type="checkbox" ${g.selected ? 'checked' : ''} onchange="bqSel(${i},this.checked)"></td>
    <td><div class="actions"><button class="btn btn-ghost btn-sm" onclick="bqMove(${i},-1)">▲</button><button class="btn btn-ghost btn-sm" onclick="bqMove(${i},1)">▼</button></div></td>
    <td><input class="input" value="${esc(g.name)}" oninput="bqName(${i},this.value)"></td>
    <td>${esc(g.orig)}${g.count != null ? ' <span class="hint">(' + g.count + ')</span>' : ''}</td>
    <td class="mono">${g.cid == null ? '—' : g.cid}</td></tr>`).join('')
    : emptyRow(5, 'fa-layer-group', 'لا توجد باقات', 'اتصل بمزوّد Xtream أو حمّل قائمة M3U.');
  bqSummary();
}
function bqSummary(){
  const c = { live: 0, movie: 0, series: 0 };
  if(BQ.mode === 'm3u') c[BQ.m3uKind] = BQ.m3u.filter(g => g.selected).length;
  else ['live','movie','series'].forEach(k => { c[k] = (BQ.g[k] || []).filter(g => g.selected).length; });
  $('bqSummary').textContent = 'المحدّد: بث مباشر ' + c.live + ' — أفلام ' + c.movie + ' — مسلسلات ' + c.series;
}
function bqSel(i, on){ bqList()[i].selected = on; bqSummary(); }
function bqName(i, v){ bqList()[i].name = v; }
function bqMove(i, d){
  const l = bqList(), q = BQ.q.trim().toLowerCase();
  const vis = x => !q || x.orig.toLowerCase().includes(q) || x.name.toLowerCase().includes(q);
  let j = i + d;
  while(j >= 0 && j < l.length && !vis(l[j])) j += d; // مع البحث: تحرّك إلى العنصر الظاهر المجاور
  if(j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]]; bqRender();
}
function bqSelAll(on){
  const q = BQ.q.trim().toLowerCase();
  bqList().forEach(g => { if(!q || g.orig.toLowerCase().includes(q) || g.name.toLowerCase().includes(q)) g.selected = on; });
  bqRender();
}
async function bqImport(){
  if(BQ.running){ BQ.stop = true; return; }
  const jobs = [];
  if(BQ.mode === 'm3u') BQ.m3u.forEach(g => { if(g.selected) jobs.push({ kind: BQ.m3uKind, g }); });
  else ['live','movie','series'].forEach(k => (BQ.g[k] || []).forEach(g => { if(g.selected) jobs.push({ kind: k, g }); }));
  if(!jobs.length){ toast('حدّد باقة واحدة على الأقل','warn'); return; }
  if(BQ.mode === 'xtream' && !BQ.source){ toast('اتصل بالمزوّد أولاً','warn'); return; }
  if(!confirm('سيتم استيراد ' + jobs.length + ' باقة. المتابعة؟')) return;
  const btn = $('bqImportBtn'), bar = $('bqProgress'), label = btn.innerHTML;
  BQ.running = true; BQ.stop = false; btn.innerHTML = '<i class="fa-solid fa-stop"></i> إيقاف'; bar.classList.add('show');
  const tot = { live: 0, movie: 0, series: 0, updated: 0, fail: 0 };
  let done = 0;
  for(const job of jobs){
    if(BQ.stop) break;
    $('bqSummary').textContent = 'جارٍ استيراد «' + job.g.name + '» (' + BQ_KIND[job.kind] + ')… ' + (done + 1) + ' من ' + jobs.length;
    try{
      if(BQ.mode === 'xtream'){
        const j = await api('/admin/xtream/import','POST',{ source_id: BQ.source.id, type: job.kind, category: { category_id: job.g.cid, name: job.g.name }, fmt: $('bqFmt').value, operator_name: state.operator }, 280000);
        if(j.success){ tot[job.kind] += j.inserted; tot.updated += j.updated; }
        else { tot.fail++; toast((j.message || 'فشل') + ' — ' + job.g.name,'err'); }
      }else{
        const seen = new Set(), rows = [];
        job.g.items.forEach(it => { if(!seen.has(it.url)){ seen.add(it.url); rows.push({ name: it.name, category: job.g.name, primary_url: it.url, logo_url: it.logo, tvg_id: it.tvg, kind: job.kind }); } });
        await ensureCats([job.g.name]);
        const r = await createChannels(rows);
        tot[job.kind] += r.ok; tot.fail += r.fail;
      }
    }catch(e){ tot.fail++; toast(opErr(e),'err'); }
    done++; bar.firstElementChild.style.width = (done / jobs.length * 100) + '%';
  }
  BQ.running = false; btn.innerHTML = label;
  setTimeout(() => { bar.classList.remove('show'); bar.firstElementChild.style.width = '0'; }, 800);
  $('bqSummary').textContent = (BQ.stop ? 'أُوقف الاستيراد — ' : 'اكتمل — ') + 'جديد: بث ' + tot.live + '، أفلام ' + tot.movie + '، مسلسلات ' + tot.series + (tot.updated ? ' — محدَّث ' + tot.updated : '') + (tot.fail ? ' — فشل ' + tot.fail : '');
  toast($('bqSummary').textContent, tot.fail ? 'warn' : 'ok');
  fetchChannels(); fetchCategories(); fetchStats();
}
// المواسم والحلقات: طلب منفصل (get_series_info) بعد استيراد المسلسلات
async function bqSyncEpisodes(){
  if(BQ.syncing){ BQ.syncStop = true; return; }
  if(!BQ.source){ toast('اتصل بالمزوّد أولاً (أو اختره من المزوّدين المحفوظين)','warn'); return; }
  const btn = $('bqSyncBtn'), label = btn.innerHTML;
  BQ.syncing = true; BQ.syncStop = false; btn.innerHTML = '<i class="fa-solid fa-stop"></i> إيقاف';
  let ok = 0, failed = 0, remaining = 1;
  try{
    while(!BQ.syncStop && remaining > 0){
      const j = await api('/admin/xtream/sync-episodes','POST',{ source_id: BQ.source.id, limit: 12, operator_name: state.operator }, 200000);
      if(!j.success){ toast(j.message || 'توقف الجلب','err'); break; }
      ok += j.ok; failed += j.failed; remaining = j.remaining;
      $('bqSyncInfo').textContent = 'جُلبت حلقات ' + ok + ' مسلسل — فشل ' + failed + ' — المتبقي ' + remaining;
      if(j.ok + j.failed === 0) break;
    }
  }catch(e){ toast(opErr(e),'err'); }
  BQ.syncing = false; btn.innerHTML = label;
  toast(BQ.syncStop ? 'أُوقف جلب الحلقات' : 'انتهى جلب المواسم والحلقات');
}

/* ---------- Categories ---------- */
async function fetchCategories(){
  try{
    const json = await api('/categories');
    if(!json.success) return;
    state.cats = json.data.map(c => c.name); state.catRows = json.data;
    const sel = $('chCat'), filter = $('channelCatFilter'), keep = filter.value;
    sel.innerHTML = json.data.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
    filter.innerHTML = '<option value="">كل التصنيفات</option>' + json.data.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
    filter.value = keep;
    $('chMoveCat').innerHTML = sel.innerHTML;
    $('catList').innerHTML = json.data.length
      ? json.data.map(c => `<li class="sortrow" draggable="true" data-id="${Number(c.id)}"><span class="grip"><i class="fa-solid fa-grip-vertical"></i></span><span class="num"></span><span class="nm" title="${esc(c.name)}">${esc(c.name)}</span><button class="btn btn-ghost btn-sm" data-mv="top" title="إلى الأعلى"><i class="fa-solid fa-angles-up"></i></button><button class="btn btn-ghost btn-sm" data-mv="up" title="أعلى"><i class="fa-solid fa-chevron-up"></i></button><button class="btn btn-ghost btn-sm" data-mv="down" title="أسفل"><i class="fa-solid fa-chevron-down"></i></button><button class="btn btn-ghost btn-sm" data-act="rename" title="تعديل الاسم"><i class="fa-solid fa-pen"></i> تعديل</button><button class="btn btn-danger btn-sm" data-act="del" title="حذف"><i class="fa-solid fa-trash"></i></button></li>`).join('')
      : '<div class="empty"><i class="fa-solid fa-layer-group"></i><b>لا توجد تصنيفات</b></div>';
    $('catSortBar').hidden = !json.data.length; catSortNum();
    const dab = $('catDelAllBtn'); if(dab) dab.disabled = !json.data.length;
  }catch(e){}
}
async function addCategory(){
  const name = $('newCatName').value.trim();
  if(!name){ toast('اكتب اسم التصنيف أولاً','warn'); return; }
  try{
    const json = await api('/categories','POST',{ name, operator_name: state.operator });
    if(json.success){ toast('تمت إضافة التصنيف'); $('newCatName').value=''; fetchCategories(); }
    else toast(json.message || 'تعذّرت الإضافة','err');
  }catch(e){ toast('خطأ في الاتصال بالسيرفر','err'); }
}
async function deleteCategory(id){
  if(!await confirmBox('سيتم حذف هذا التصنيف، وتنتقل قنواته إلى «عامة». هل تريد المتابعة؟','حذف تصنيف')) return;
  try{
    const j = await api('/categories/'+id,'DELETE',{ operator_name: state.operator });
    if(j.success !== false){ toast('تم حذف التصنيف' + (j.moved ? ' ونُقلت ' + j.moved + ' قناة إلى «عامة»' : '')); fetchCategories(); fetchChannels(); }
    else toast(j.message || 'تعذّر الحذف','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function deleteAllCategories(){
  const rows = (state.catRows || []).slice();
  if(!rows.length){ toast('لا توجد تصنيفات للحذف','warn'); return; }
  if(!await confirmBox('سيتم حذف جميع التصنيفات (' + rows.length + ')، وتنتقل كل قنواتها إلى «عامة». لا يمكن التراجع عن هذه العملية.','حذف كل التصنيفات')) return;
  const v = await formBox('تأكيد الحذف النهائي', [{ label: 'اكتب كلمة «حذف» للتأكيد', value: '' }]);
  if(!v || v[0].trim() !== 'حذف'){ toast('لم يتم التأكيد، أُلغيت العملية','warn'); return; }
  const btn = $('catDelAllBtn'); btn.disabled = true;
  let ok = 0, fail = 0, moved = 0;
  try{
    for(let i = 0; i < rows.length; i += 5){
      btn.innerHTML = '<span class="spin"></span> ' + Math.min(i + 5, rows.length) + ' / ' + rows.length;
      await Promise.all(rows.slice(i, i + 5).map(async c => {
        try{
          const j = await api('/categories/' + Number(c.id), 'DELETE', { operator_name: state.operator });
          if(j.success !== false){ ok++; moved += Number(j.moved) || 0; } else fail++;
        }catch(e){ fail++; }
      }));
    }
  } finally {
    btn.innerHTML = '<i class="fa-solid fa-trash-can"></i> حذف كل التصنيفات';
  }
  toast('تم حذف ' + ok + ' تصنيف' + (moved ? ' ونُقلت ' + moved + ' قناة إلى «عامة»' : '') + (fail ? ' — تعذّر حذف ' + fail : ''), fail ? 'warn' : undefined);
  fetchCategories(); fetchChannels();
}
async function renameCategory(id){
  const c = (state.catRows || []).find(x => Number(x.id) === id); if(!c) return;
  const v = await formBox('إعادة تسمية التصنيف', [{ label: 'الاسم الجديد', value: c.name }]);
  if(!v) return;
  const name = v[0].trim(); if(!name || name === c.name) return;
  try{
    const j = await api('/categories/' + id,'PUT',{ name, operator_name: state.operator });
    if(j.success){ toast('تمت إعادة التسمية' + (j.updated ? ' وحُدّثت ' + j.updated + ' قناة' : '')); fetchCategories(); fetchChannels(); }
    else toast(j.message || 'تعذّرت العملية','err');
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- ترتيب وتعديل وحذف التصنيفات ---------- */
function catSortNum(){ [...$('catList').querySelectorAll('li')].forEach((li, i) => { const n = li.querySelector('.num'); if(n) n.textContent = i + 1; }); }
function catSortAlpha(){
  const ul = $('catList');
  [...ul.querySelectorAll('li')].sort((a, b) => a.querySelector('.nm').textContent.localeCompare(b.querySelector('.nm').textContent, undefined, { numeric:true, sensitivity:'base' })).forEach(li => ul.appendChild(li));
  catSortNum();
}
async function saveCatOrder(){
  const ids = [...$('catList').querySelectorAll('li')].map(li => Number(li.dataset.id));
  if(!ids.length) return;
  const btn = $('catSortSave'); setBusy(btn, true);
  try{
    const j = await api('/categories/reorder','POST',{ ids, operator_name: state.operator }, 60000);
    if(j.success){ toast(j.failed ? 'حُفظ ' + j.updated + ' وفشل ' + j.failed + ' تصنيف' : 'تم حفظ ترتيب التصنيفات', j.failed ? 'warn' : undefined); fetchCategories(); }
    else toast(j.message || 'تعذّر حفظ الترتيب','err');
  }catch(e){ toast(opErr(e),'err'); }
  finally{ setBusy(btn, false); }
}
(function(){
  const ul = $('catList'); let drag = null;
  const clr = () => ul.querySelectorAll('.over-top,.over-bot').forEach(x => x.classList.remove('over-top','over-bot'));
  ul.addEventListener('click', e => {
    const b = e.target.closest('button'); if(!b) return;
    const li = b.closest('li'); if(!li) return;
    if(b.dataset.act === 'rename'){ renameCategory(Number(li.dataset.id)); return; }
    if(b.dataset.act === 'del'){ deleteCategory(Number(li.dataset.id)); return; }
    const mv = b.dataset.mv; if(!mv) return;
    if(mv === 'top') ul.prepend(li);
    else if(mv === 'up' && li.previousElementSibling) ul.insertBefore(li, li.previousElementSibling);
    else if(mv === 'down' && li.nextElementSibling) ul.insertBefore(li.nextElementSibling, li);
    catSortNum(); li.scrollIntoView({ block:'nearest' });
  });
  ul.addEventListener('dragstart', e => {
    drag = e.target.closest('li'); if(!drag) return;
    drag.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move';
    try{ e.dataTransfer.setData('text/plain', drag.dataset.id); }catch(_){}
  });
  ul.addEventListener('dragover', e => {
    if(!drag) return; e.preventDefault(); clr();
    const li = e.target.closest('li'); if(!li || li === drag) return;
    const r = li.getBoundingClientRect();
    li.classList.add(e.clientY > r.top + r.height / 2 ? 'over-bot' : 'over-top');
  });
  ul.addEventListener('drop', e => {
    if(!drag) return; e.preventDefault();
    const li = e.target.closest('li');
    if(li && li !== drag){ const r = li.getBoundingClientRect(); ul.insertBefore(drag, e.clientY > r.top + r.height / 2 ? li.nextElementSibling : li); }
    catSortNum();
  });
  ul.addEventListener('dragend', () => { if(drag) drag.classList.remove('dragging'); drag = null; clr(); });
})();

/* ---------- Codes ---------- */
async function generateCode(){
  const btn = $('genBtn'); setBusy(btn,true);
  const n = Math.min(50, Math.max(1, parseInt($('genCount').value) || 1));
  const codes = []; let err = '';
  try{
    for(let i = 0; i < n; i++){
      const json = await api('/generate-code','POST',{
        duration: $('genDuration').value, max_devices: $('genDevices').value,
        customer_name: $('genCustomer').value.trim(), customer_phone: $('genPhone').value.trim(), amount: $('genAmount').value,
        note: $('genNote').value.trim(), operator_name: state.operator });
      if(json.success) codes.push(json.code); else { err = json.message || 'تعذّر توليد الكود'; break; }
    }
  }catch(e){ err = 'خطأ في الاتصال بالسيرفر'; }
  finally{ setBusy(btn,false); }
  if(codes.length){
    $('codeOutput').textContent = codes.join('\n'); $('codeOutput').style.whiteSpace = 'pre-line';
    $('generatedResult').classList.remove('show'); void $('generatedResult').offsetWidth;
    $('generatedResult').classList.add('show');
    toast(codes.length > 1 ? 'تم توليد ' + codes.length + ' كود' : 'تم توليد الكود'); fetchCodesManagement(); fetchStats();
  }
  if(err) toast(err + (codes.length ? ' (تم توليد ' + codes.length + ' فقط)' : ''),'err');
}
function copyText(text, msg){
  const fallback = () => { const t=document.createElement('textarea'); t.value=text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast(msg); };
  if(navigator.clipboard) navigator.clipboard.writeText(text).then(()=>toast(msg), fallback); else fallback();
}
function copyCode(){ copyText($('codeOutput').textContent, 'تم نسخ الكود'); }

async function fetchCodesManagement(){
  try{
    const json = await api('/admin/codes');
    if(json.success){ state.codes = json.data; $('navCodeCount').textContent = state.codes.length; renderCodesTable(); updateDonut(); }
  }catch(e){}
}
const daysLeft = c => c.expires_at ? Math.ceil((new Date(c.expires_at) - Date.now()) / 864e5) : null;
const isSoon = c => { const d = daysLeft(c); return codeKind(c) === 'active' && d !== null && d >= 0 && d <= 7; };
const isTrial = c => (Number(c.duration_days) || 30) <= 3;
function renderCodesTable(){
  if($('renewalsTable')) renderRenewals();
  const counts = { all: state.codes.length, active:0, expired:0, blocked:0, soon:0, trial:0 };
  state.codes.forEach(c => { counts[codeKind(c)]++; if(isSoon(c)) counts.soon++; if(isTrial(c)) counts.trial++; });
  $('tcAll').textContent = counts.all; $('tcActive').textContent = counts.active;
  $('tcExpired').textContent = counts.expired; $('tcBlocked').textContent = counts.blocked; $('tcSoon').textContent = counts.soon; $('tcTrial').textContent = counts.trial;

  // ملخص الدخل (حسب حقل المبلغ) وعدد الأكواد لكل مشغل هذا الشهر
  let sum = $('codesSummary');
  if(!sum){ sum = document.createElement('div'); sum.id = 'codesSummary'; sum.className = 'hint'; sum.style.margin = '8px 4px'; $('codesManagementTable').closest('.table-wrap').before(sum); }
  const now = new Date(), inMonth = c => { const d = new Date(c.created_at); return !isNaN(d) && d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear(); };
  const monthCodes = state.codes.filter(inMonth);
  const monthSum = monthCodes.reduce((t, c) => t + (Number(c.amount) || 0), 0);
  const totalSum = state.codes.reduce((t, c) => t + (Number(c.amount) || 0), 0);
  const perOp = {}; monthCodes.forEach(c => { const k = c.created_by || '—'; perOp[k] = (perOp[k] || 0) + 1; });
  sum.innerHTML = 'دخل هذا الشهر: <b>' + monthSum + '</b> (' + monthCodes.length + ' كود) · الإجمالي: <b>' + totalSum + '</b>' +
    (Object.keys(perOp).length ? ' · لكل مشغل: ' + Object.entries(perOp).map(([k, v]) => esc(k) + ' ' + v).join('، ') : '');

  const q = $('codeSearch').value.trim().toLowerCase();
  const tabOk = c => state.tab === 'all' || (state.tab === 'soon' ? isSoon(c) : state.tab === 'trial' ? isTrial(c) : codeKind(c) === state.tab);
  const list = state.codes.filter(c => tabOk(c) &&
    (!q || [c.code, c.customer_name, c.customer_phone, c.device_name, c.used_by_device].some(v => String(v || '').toLowerCase().includes(q))));
  const tb = $('codesManagementTable');
  if(!list.length){ tb.innerHTML = emptyRow(7,'fa-key','لا توجد أكواد','لا نتائج في هذا التصنيف.'); return; }
  tb.innerHTML = list.map(c => {
    const kind = codeKind(c), id = Number(c.id), d = daysLeft(c);
    const badge = kind==='blocked' ? '<span class="badge b-bad">محظور</span>' : kind==='expired' ? '<span class="badge b-warn">منتهي</span>' : '<span class="badge b-ok">نشط</span>';
    const exp = c.expires_at ? fmtDate(c.expires_at,true) + (d !== null && d >= 0 ? ' <span class="hint">(' + d + ' يوم)</span>' : '') : '—';
    const devs = c.devices || [];
    const devCell = devs.length
      ? devs.map(x => '<div><b>' + esc(x.device_name || 'جهاز') + '</b> <code class="hint">' + esc(x.device_id) + '</code>' + (x.is_blocked ? ' <span class="badge b-bad">محظور</span>' : '') + ' <button class="btn btn-sm btn-ghost" data-code="' + id + '" data-dev="' + esc(x.device_id) + '" data-blocked="' + (x.is_blocked ? 1 : 0) + '" onclick="devAction(this,\'block\')" title="' + (x.is_blocked ? 'رفع الحظر' : 'حظر الجهاز') + '"><i class="fa-solid ' + (x.is_blocked ? 'fa-unlock' : 'fa-ban') + '"></i></button><button class="btn btn-sm btn-ghost" data-code="' + id + '" data-dev="' + esc(x.device_id) + '" onclick="devAction(this,\'remove\')" title="إزالة الجهاز"><i class="fa-solid fa-xmark"></i></button></div>').join('') + '<span class="hint">' + devs.length + '/' + (c.max_devices || 1) + '</span>'
      : c.used_by_device ? (c.device_name ? '<b>' + esc(c.device_name) + '</b><div><code class="hint">' + esc(c.used_by_device) + '</code></div>' : '<code>' + esc(c.used_by_device) + '</code>')
      : '<span class="badge b-mute">غير مرتبط</span>';
    return `<tr>
      <td><code>${esc(c.code)}</code></td>
      <td>${c.customer_name ? '<b>'+esc(c.customer_name)+'</b>' : '<span class="hint">—</span>'}${c.customer_phone ? '<div class="hint">'+esc(c.customer_phone)+'</div>' : ''}${c.note ? '<div class="hint">'+esc(c.note)+'</div>' : ''}</td>
      <td>${exp}</td>
      <td>${devCell}</td>
      <td>${fmtDate(c.last_login_at)}</td>
      <td>${badge}</td>
      <td><div class="actions">
        ${c.customer_phone ? '<a class="btn btn-sm btn-ok" target="_blank" rel="noopener" href="' + esc(waLink(c)) + '"><i class="fa-brands fa-whatsapp"></i></a>' : ''}
        <button class="btn btn-sm btn-ok" onclick="extendCode(${id})"><i class="fa-solid fa-calendar-plus"></i> تمديد</button>
        <button class="btn btn-sm btn-ghost" onclick="editCode(${id})"><i class="fa-solid fa-pen"></i></button>
        <button class="btn btn-sm btn-ghost" onclick="showCodeLogins(${id})" title="سجل الدخول"><i class="fa-solid fa-clock-rotate-left"></i></button>
        <button class="btn btn-sm ${c.is_blocked?'btn-ok':'btn-danger'}" onclick="toggleCodeStatus(${id}, ${!c.is_blocked})"><i class="fa-solid ${c.is_blocked?'fa-unlock':'fa-ban'}"></i> ${c.is_blocked?'تفعيل':'حظر'}</button>
        <button class="btn btn-sm btn-warn" onclick="resetDevice(${id})"><i class="fa-solid fa-mobile-screen"></i> تصفير</button>
        <button class="btn btn-sm btn-danger" onclick="deleteCode(${id})"><i class="fa-solid fa-trash"></i></button>
      </div></td>
    </tr>`;
  }).join('');
}
async function extendCode(id){
  const v = await formBox('تمديد الاشتراك', [{ label:'مدة التمديد', type:'select', value:'30',
    options:[['7','7 أيام'],['30','30 يوم (شهر)'],['90','90 يوم (3 أشهر)'],['180','180 يوم (6 أشهر)'],['365','365 يوم (سنة)']] },
    { label:'المبلغ المدفوع (اختياري)', type:'number' }], 'تمديد');
  if(!v) return;
  const days = parseInt(v[0]);
  try{
    const j = await api('/admin/extend-code','POST',{ id, days, amount: v[1], operator_name: state.operator });
    if(j.success){ toast('تم تمديد الاشتراك ' + days + ' يوم'); fetchCodesManagement(); fetchStats(); } else toast(j.message || 'تعذّر التمديد','err');
  }catch(e){ toast(opErr(e),'err'); }
}
function currentCodesList(){
  const q = $('codeSearch').value.trim().toLowerCase();
  const tabOk = c => state.tab === 'all' || (state.tab === 'soon' ? isSoon(c) : state.tab === 'trial' ? isTrial(c) : codeKind(c) === state.tab);
  return state.codes.filter(c => tabOk(c) &&
    (!q || [c.code, c.customer_name, c.customer_phone, c.device_name, c.used_by_device].some(v => String(v || '').toLowerCase().includes(q))));
}
async function bulkExtendCodes(){
  const list = currentCodesList();
  if(!list.length){ toast('لا توجد أكواد في القائمة الحالية','warn'); return; }
  const v = await formBox('تمديد جماعي (' + list.length + ' كود)', [{ label:'مدة التمديد لكل الأكواد المعروضة', type:'select', value:'7',
    options:[['1','يوم واحد'],['3','3 أيام'],['7','7 أيام'],['30','30 يوم (شهر)'],['90','90 يوم (3 أشهر)'],['365','365 يوم (سنة)']] }], 'تمديد الكل');
  if(!v) return;
  const days = parseInt(v[0]);
  if(!await confirmBox('سيتم تمديد ' + list.length + ' كود بمدة ' + days + ' يوم. العملية تشمل كل الأكواد المعروضة حسب التبويب والبحث الحاليين.','تمديد جماعي')) return;
  let ok = 0, fail = 0;
  for(let i = 0; i < list.length; i += 5){
    toast('جارٍ التمديد… ' + Math.min(i + 5, list.length) + ' / ' + list.length);
    await Promise.all(list.slice(i, i + 5).map(async c => {
      try{ const j = await api('/admin/extend-code','POST',{ id: Number(c.id), days, amount: '', operator_name: state.operator }); j.success ? ok++ : fail++; }
      catch(e){ fail++; }
    }));
  }
  toast('تم تمديد ' + ok + ' كود ' + days + ' يوم' + (fail ? ' — تعذّر ' + fail : ''), fail ? 'warn' : undefined);
  fetchCodesManagement(); fetchStats();
}
async function editCode(id){
  const c = state.codes.find(x => Number(x.id) === id); if(!c) return;
  const v = await formBox('بيانات العميل', [
    { label:'اسم العميل', value:c.customer_name || '' },
    { label:'هاتف العميل (واتساب)', type:'tel', value:c.customer_phone || '' },
    { label:'ملاحظة', value:c.note || '' }]);
  if(!v) return;
  try{
    const j = await api('/admin/codes/' + id,'PUT',{ customer_name: v[0].trim(), customer_phone: v[1].trim(), note: v[2].trim(), operator_name: state.operator });
    if(j.success){ toast('تم الحفظ'); fetchCodesManagement(); } else toast(j.message || 'تعذّر الحفظ (تأكد من تنفيذ SQL)','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function deleteCode(id){
  if(!await confirmBox('سيتم حذف الكود نهائياً وسيتوقف عمله على الجهاز المرتبط به.','حذف كود')) return;
  try{
    const j = await api('/admin/codes/' + id,'DELETE',{ operator_name: state.operator });
    if(j.success !== false){ toast('تم حذف الكود'); fetchCodesManagement(); fetchStats(); } else toast(j.message || 'تعذّر الحذف','err');
  }catch(e){ toast(opErr(e),'err'); }
}
function exportCodesCSV(){
  if(!state.codes.length){ toast('لا توجد أكواد للتصدير','warn'); return; }
  const q = v => { v = String(v == null ? '' : v); if(/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g,'""') + '"'; };
  const rows = [['code','customer','phone','amount','created_by','note','expires_at','status','devices','last_login']].concat(state.codes.map(c =>
    [c.code, c.customer_name || '', c.customer_phone || '', c.amount || '', c.created_by || '', c.note || '', c.expires_at || '', codeKind(c),
     (c.devices || []).map(x => (x.device_name || '') + ' ' + x.device_id).join(' | ') || c.used_by_device || '', c.last_login_at || '']));
  const blob = new Blob(['\uFEFF' + rows.map(r => r.map(q).join(',')).join('\n')], { type:'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'codes-' + new Date().toISOString().slice(0,10) + '.csv'; a.click(); URL.revokeObjectURL(a.href);
}
async function resetDevice(id){
  if(!await confirmBox('سيتم فك ارتباط الجهاز الحالي بهذا الكود ليتمكن من الاستخدام على جهاز آخر.','تصفير الجهاز')) return;
  try{
    const json = await api('/admin/reset-device','POST',{ id, operator_name: state.operator });
    if(json.success){ toast('تم تصفير الجهاز'); fetchCodesManagement(); } else toast(json.message || 'تعذّر التنفيذ','err');
  }catch(e){ toast('خطأ في الاتصال بالسيرفر','err'); }
}
async function toggleCodeStatus(id, isBlocked){
  if(!await confirmBox(isBlocked ? 'سيتم حظر هذا الكود ومنع استخدامه.' : 'سيتم إلغاء حظر هذا الكود.', isBlocked?'حظر الكود':'تفعيل الكود')) return;
  try{
    const json = await api('/admin/toggle-code-block','POST',{ id, is_blocked:isBlocked, operator_name: state.operator });
    if(json.success){ toast(isBlocked?'تم حظر الكود':'تم تفعيل الكود'); fetchCodesManagement(); fetchStats(); } else toast(json.message || 'تعذّر التنفيذ','err');
  }catch(e){ toast('خطأ في الاتصال بالسيرفر','err'); }
}

/* ---------- Health ---------- */
const REASONS = {
  timeout:'انتهت المهلة (السيرفر لا يرد)', dns:'اسم النطاق غير موجود', connection:'فشل الاتصال بالسيرفر',
  tls:'مشكلة في شهادة SSL', http_error:'السيرفر رفض الطلب', html_page:'الرابط يرجع صفحة ويب وليس بثاً',
  bad_playlist:'قائمة m3u8 غير صالحة', not_stream:'الرابط لا يرجع بثاً فيديو', empty:'لا توجد بيانات في البث', bad_url:'رابط غير صالح', blocked:'عنوان داخلي غير مسموح'
};
const reasonLabel = (r, msg) => REASONS[r] || msg || r || 'سبب غير معروف';
const typeLabel = t => t === 'hls' ? 'HLS (m3u8) — تم جلب مقطع فعلي' : 'بث مباشر';

async function checkOne(btn){
  const name = btn.dataset.name, url = btn.dataset.url, id = btn.dataset.id;
  setBusy(btn, true);
  try{
    const json = await api('/admin/check-stream','POST',{ id, name, url, operator_name: state.operator });
    if(json.success && json.data){
      const d = json.data;
      state.health[id ? 'id:' + id : 'n:' + name] = { status:d.status, ms:d.response_time_ms, reason:d.reason, message:d.message, http:d.http_status };
      renderChannels();
      if(d.status === 'online') toast(`${name}: يعمل (${d.response_time_ms} ms)`);
      else toast(`${name}: منقطع — ${reasonLabel(d.reason, d.message)}`, 'warn');
    } else toast(json.message || 'تعذّر الفحص. تأكد من تحديث السيرفر بملف health-check.js','err');
  }catch(e){ toast(String(e.message).indexOf('404') > -1 ? 'السيرفر لم يُحدَّث بعد بملف الفحص الحقيقي (health-check.js)' : 'تعذّر الاتصال بالسيرفر','err'); }
  finally{ if(btn.isConnected) setBusy(btn,false); }
}

async function runStreamHealthCheck(){
  const btn = $('healthBtn'); setBusy(btn,true);
  $('healthTable').innerHTML = emptyRow(6,'fa-spinner fa-spin','جاري فحص القنوات…','قد يستغرق ذلك بعض الوقت.');
  try{
    const json = await api('/admin/check-streams','POST',{ operator_name: state.operator });
    if(!json.success){ toast(json.message || 'فشل الفحص','err'); return; }
    const now = new Date().toLocaleTimeString('ar-TN');
    state.health = {};
    let on=0, off=0, sum=0;
    json.data.forEach(i => {
      state.health[hk(i)] = { status:i.status, ms:i.response_time_ms, reason:i.reason, message:i.message, http:i.http_status };
      if(i.status==='online'){ on++; sum += Number(i.response_time_ms)||0; } else off++;
    });
    $('hOn').textContent = on; $('hOff').textContent = off;
    $('hAvg').textContent = on ? Math.round(sum/on) + ' ms' : '—';
    $('healthSummary').hidden = false;
    $('healthTable').innerHTML = json.data.length ? json.data.map(i => `<tr>
      <td><b>${esc(i.name)}</b></td>
      <td>${i.status==='online' ? '<span class="badge b-ok">يعمل</span>' : '<span class="badge b-bad">منقطع</span>'}</td>
      <td class="mono">${i.status==='online' ? esc(i.response_time_ms)+' ms' : '—'}</td>
      <td class="mono">${esc(i.http_status || '—')}</td><td>${i.reason === undefined ? '<span class="badge b-warn">فحص قديم</span>' : i.status==='online' ? '<span class="hint">'+esc(typeLabel(i.type))+'</span>' : esc(reasonLabel(i.reason, i.message))}</td><td>${now}</td></tr>`).join('') : emptyRow(6,'fa-tower-broadcast','لا توجد قنوات للفحص');
    renderChannels();
    if(json.data.length && json.data.every(i => i.reason === undefined)) toast('تنبيه: السيرفر لا يزال يشغّل الفاحص القديم (لا يتحقق من البث فعلياً). حدّث server.js و health-check.js على Render.','warn');
    toast(`اكتمل الفحص: ${on} تعمل / ${off} منقطعة`, off ? 'warn' : 'ok');
  }catch(e){
    $('healthTable').innerHTML = emptyRow(6,'fa-circle-exclamation','فشل تنفيذ الفحص','تحقق من اتصال السيرفر وحاول مجدداً.');
    toast('حدث خطأ أثناء الاتصال بالسيرفر','err');
  }finally{ setBusy(btn,false); }
}

/* ---------- IPTV Checker ---------- */
const IPTV = { items:[], results:[], running:false, stop:false, filter:'all', m3u:'' };

function xtStatusAr(d){
  if(!d.auth) return 'بيانات الدخول خاطئة';
  const m = { active:'نشط', expired:'منتهي', banned:'محظور', disabled:'معطّل' };
  const k = String(d.status || '').toLowerCase();
  return m[k] || d.status || 'غير معروف';
}
function renderXtream(d){
  const box = $('xtResult');
  IPTV.m3u = d.m3u_url || '';
  const good = d.auth && String(d.status || '').toLowerCase() === 'active' && (d.days_left == null || d.days_left >= 0);
  if(!d.auth){
    box.innerHTML = '<div class="note warn"><i class="fa-solid fa-triangle-exclamation"></i><div>السيرفر رفض اسم المستخدم أو كلمة المرور.</div></div>';
    box.hidden = false; return;
  }
  const exp = d.exp_date ? fmtDate(d.exp_date, true) : 'غير محدود';
  const left = d.days_left == null ? 'اشتراك مفتوح' : (d.days_left >= 0 ? 'متبقي ' + d.days_left + ' يوم' : 'منتهي منذ ' + (-d.days_left) + ' يوم');
  const full = d.max_connections > 0 && d.active_connections >= d.max_connections;
  box.innerHTML =
    '<div class="grid g-4">' +
      '<div class="stat ' + (good ? 's-green' : 's-pink') + '"><div class="stat-ico"><i class="fa-solid ' + (good ? 'fa-circle-check' : 'fa-circle-xmark') + '"></i></div><div><small>حالة الحساب</small><b style="font-size:22px">' + esc(xtStatusAr(d)) + '</b></div></div>' +
      '<div class="stat s-amber"><div class="stat-ico"><i class="fa-solid fa-calendar-day"></i></div><div><small>ينتهي في</small><b style="font-size:20px">' + esc(exp) + '</b><small>' + esc(left) + '</small></div></div>' +
      '<div class="stat ' + (full ? 's-pink' : 's-blue') + '"><div class="stat-ico"><i class="fa-solid fa-users"></i></div><div><small>الاتصالات (مستخدمة / مسموحة)</small><b>' + esc(d.active_connections) + ' / ' + esc(d.max_connections || '∞') + '</b></div></div>' +
      '<div class="stat s-red"><div class="stat-ico"><i class="fa-solid fa-tag"></i></div><div><small>نوع الاشتراك</small><b style="font-size:22px">' + (d.is_trial ? 'تجريبي' : 'مدفوع') + '</b>' + (d.created_at ? '<small>أُنشئ ' + esc(fmtDate(d.created_at, true)) + '</small>' : '') + '</div></div>' +
    '</div>' +
    '<div style="margin-top:16px"><button class="btn btn-primary" onclick="useXtreamPlaylist()"><i class="fa-solid fa-list-check"></i> فحص قنوات هذا الحساب</button></div>';
  box.hidden = false;
}
async function xtreamCheck(){
  const host = $('xtHost').value.trim(), username = $('xtUser').value.trim(), password = $('xtPass').value;
  if(!host || !username || !password){ toast('أدخل عنوان السيرفر واسم المستخدم وكلمة المرور','warn'); return; }
  const btn = $('xtBtn'); setBusy(btn, true);
  try{
    const json = await api('/admin/xtream-info','POST',{ host, username, password, operator_name: state.operator });
    if(json.success && json.data) renderXtream(json.data);
    else { $('xtResult').hidden = true; toast(json.message || 'تعذّر فحص الحساب','err'); }
  }catch(e){ toast(String(e.message).indexOf('404') > -1 ? 'السيرفر لم يُحدَّث بعد بملف health-check.js' : 'تعذّر الاتصال بالسيرفر','err'); }
  finally{ setBusy(btn, false); }
}
function useXtreamPlaylist(){
  if(!IPTV.m3u) return;
  $('plUrl').value = IPTV.m3u;
  runPlaylistCheck();
}
function plFileSelect(ev){
  const f = ev.target.files[0]; if(!f) return;
  const r = new FileReader();
  r.onload = e => { $('plText').value = e.target.result; };
  r.readAsText(f);
}
function setPlButton(running){
  $('plBtn').innerHTML = running ? '<i class="fa-solid fa-stop"></i> إيقاف الفحص' : '<i class="fa-solid fa-play"></i> بدء الفحص';
}
async function runPlaylistCheck(){
  if(IPTV.running){ IPTV.stop = true; return; }
  const url = $('plUrl').value.trim();
  let text = $('plText').value.trim();
  IPTV.running = true; IPTV.stop = false; setPlButton(true);
  try{
    if(url){
      toast('جاري تحميل القائمة من سيرفر المزوّد…','info');
      const json = await api('/admin/fetch-playlist','POST',{ url });
      if(!json.success){ toast(json.message || 'تعذّر تحميل القائمة','err'); return; }
      text = json.data.content;
      if(json.data.truncated) toast('القائمة ضخمة وتم تحميل جزء منها فقط','warn');
    }
    if(!text){ toast('أدخل رابط القائمة أو ارفع ملفاً أو الصق المحتوى','warn'); return; }
    const seen = {};
    let items = parseM3U(text).filter(i => { if(seen[i.url]) return false; seen[i.url] = 1; return true; });
    const lim = Number($('plLimit').value);
    if(lim > 0) items = items.slice(0, lim);
    if(!items.length){ toast('لم يتم العثور على قنوات في القائمة','warn'); return; }
    IPTV.items = items; IPTV.results = []; IPTV.filter = 'all';
    document.querySelectorAll('#plTabs .tab').forEach(t => t.classList.toggle('active', t.dataset.pf === 'all'));
    $('plResults').hidden = false; renderPl();
    const BATCH = 20;
    for(let i = 0; i < items.length; i += BATCH){
      if(IPTV.stop) break;
      const batch = items.slice(i, i + BATCH);
      const json = await api('/admin/check-batch','POST',{ items: batch.map(b => ({ name:b.name, url:b.url })) });
      if(!json.success) throw new Error(json.message || 'فشل الفحص');
      json.data.forEach((r, k) => IPTV.results.push(Object.assign({}, batch[k], r)));
      renderPl();
    }
    toast(IPTV.stop ? 'تم إيقاف الفحص' : 'اكتمل فحص القائمة', IPTV.stop ? 'warn' : 'ok');
  }catch(e){
    toast(String(e.message).indexOf('404') > -1 ? 'السيرفر لم يُحدَّث بعد بملف health-check.js' : (e.message || 'حدث خطأ أثناء الفحص'),'err');
  }finally{
    IPTV.running = false; IPTV.stop = false; setPlButton(false); renderPl();
  }
}
function renderPl(){
  const R = IPTV.results, total = IPTV.items.length;
  const on = R.filter(r => r.status === 'online'), off = R.length - on.length;
  const avg = on.length ? Math.round(on.reduce((s, r) => s + (Number(r.response_time_ms) || 0), 0) / on.length) : 0;
  $('plOn').textContent = on.length; $('plOff').textContent = off;
  $('plAvg').textContent = on.length ? avg + ' ms' : '—';
  $('plLeft').textContent = Math.max(total - R.length, 0);
  $('plBar').firstElementChild.style.width = (total ? R.length / total * 100 : 0) + '%';
  $('plTcAll').textContent = R.length; $('plTcOn').textContent = on.length; $('plTcOff').textContent = off;
  const list = R.filter(r => IPTV.filter === 'all' || (IPTV.filter === 'online' ? r.status === 'online' : r.status !== 'online'));
  const shown = list.slice(0, 200);
  $('plTable').innerHTML = shown.length
    ? shown.map(r => '<tr><td><b>' + esc(r.name) + '</b></td><td>' + (r.group ? '<span class="badge b-info">' + esc(r.group) + '</span>' : '—') + '</td>' +
        '<td>' + (r.status === 'online' ? '<span class="badge b-ok">يعمل</span>' : '<span class="badge b-bad">منقطع</span>') + '</td>' +
        '<td class="mono">' + (r.status === 'online' ? esc(r.response_time_ms) + ' ms' : '—') + '</td>' +
        '<td class="mono">' + esc(r.http_status || '—') + '</td>' +
        '<td>' + (r.status === 'online' ? '<span class="hint">' + esc(typeLabel(r.type)) + '</span>' : esc(reasonLabel(r.reason, r.message))) + '</td></tr>').join('') +
      (list.length > 200 ? '<tr><td colspan="6" class="hint" style="text-align:center">عرض أول 200 نتيجة من ' + list.length + '</td></tr>' : '')
    : emptyRow(6, 'fa-inbox', IPTV.running ? 'جاري الفحص…' : 'لا توجد نتائج');
  $('plImportBtn').disabled = !on.length || IPTV.running;
}
$('plTabs').addEventListener('click', e => {
  const b = e.target.closest('.tab'); if(!b) return;
  IPTV.filter = b.dataset.pf;
  document.querySelectorAll('#plTabs .tab').forEach(t => t.classList.toggle('active', t === b));
  renderPl();
});
async function importWorking(){
  const ok = IPTV.results.filter(r => r.status === 'online');
  if(!ok.length) return;
  if(!await confirmBox('سيتم إضافة ' + ok.length + ' قناة عاملة إلى قائمة القنوات.', 'استيراد القنوات العاملة')) return;
  const useGroup = $('plUseGroup').checked, btn = $('plImportBtn');
  btn.disabled = true;
  const catOf = r => (useGroup && normCat(r.group)) ? normCat(r.group) : DEF_CAT;
  const catMap = await ensureCats([...new Set(ok.map(catOf))]);
  let done = 0, fail = 0;
  for(let i = 0; i < ok.length; i += 5){
    await Promise.all(ok.slice(i, i + 5).map(async r => {
      try{
        const j = await api('/channels','POST',{ name:r.name, category:catMap[catOf(r)] || catOf(r), primary_url:r.url, operator_name:state.operator });
        j.success ? done++ : fail++;
      }catch(e){ fail++; }
    }));
  }
  toast('تم استيراد ' + done + ' قناة' + (fail ? ' — فشل ' + fail : ''), fail ? 'warn' : 'ok');
  btn.disabled = false;
  fetchChannels(); fetchStats(); fetchCategories();
}

/* ---------- Matches ---------- */
async function fetchMatches(){
  try{
    const json = await api('/matches');
    if(!json.success) return;
    state.matches = json.data;
    $('matchesTable').innerHTML = json.data.length ? json.data.map(m => `<tr>
      <td><b>${esc(m.match_title)}</b></td><td>${esc(m.tournament)}</td><td>${esc(m.channel_name)}</td>
      <td>${fmtDate(m.match_time)}</td>
      <td><div class="actions"><button class="btn btn-ghost btn-sm" onclick="editMatch(${Number(m.id)})"><i class="fa-solid fa-pen"></i> تعديل</button><button class="btn btn-danger btn-sm" onclick="deleteMatch(${Number(m.id)})"><i class="fa-solid fa-trash"></i> حذف</button></div></td></tr>`).join('')
      : emptyRow(5,'fa-futbol','لا توجد مباريات مجدولة');
  }catch(e){}
}
function updateMatchForm(){
  const edit = state.editMatch != null;
  $('mSubmit').innerHTML = edit ? '<i class="fa-solid fa-floppy-disk"></i> حفظ التعديل' : '<i class="fa-solid fa-plus"></i> إضافة';
  $('mCancel').hidden = !edit;
}
function editMatch(id){
  const m = (state.matches || []).find(x => Number(x.id) === id); if(!m) return;
  state.editMatch = id;
  $('matchTitle').value = m.match_title || ''; $('matchTournament').value = m.tournament || ''; $('matchChannel').value = m.channel_name || '';
  const d = new Date(m.match_time);
  $('matchTime').value = isNaN(d) ? '' : new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0,16);
  updateMatchForm(); window.scrollTo({top:0, behavior:'smooth'}); $('matchTitle').focus();
}
function cancelMatchEdit(){ state.editMatch = null; $('matchTitle').closest('form').reset(); updateMatchForm(); }
async function addMatch(e){
  e.preventDefault();
  const btn = $('mSubmit'); setBusy(btn,true);
  const ed = state.editMatch, form = e.target;
  const body = { match_title:$('matchTitle').value.trim(), tournament:$('matchTournament').value.trim(),
    channel_name:$('matchChannel').value.trim(), match_time:$('matchTime').value, operator_name:state.operator };
  try{
    const json = ed != null ? await api('/matches/' + ed,'PUT',body) : await api('/matches','POST',body);
    if(json.success !== false){ toast(ed != null ? 'تم حفظ التعديل' : 'تمت إضافة المباراة'); state.editMatch = null; form.reset(); fetchMatches(); }
    else toast(json.message || 'تعذّرت العملية','err');
  }catch(err){ toast(ed != null ? opErr(err) : 'خطأ في الاتصال بالسيرفر','err'); }
  finally{ setBusy(btn,false); updateMatchForm(); }
}
async function deleteMatch(id){
  if(!await confirmBox('هل تريد حذف هذه المباراة من الجدول؟','حذف مباراة')) return;
  try{ await api('/matches/'+id,'DELETE'); toast('تم حذف المباراة'); fetchMatches(); }
  catch(e){ toast('خطأ في الاتصال بالسيرفر','err'); }
}

/* ---------- Operators ---------- */
async function fetchOperators(){
  try{
    const json = await api('/operators');
    if(!json.success) return;
    $('operatorsTable').innerHTML = json.data.length ? json.data.map(op => `<tr>
      <td><b>${esc(op.name)}</b></td>
      <td><span class="badge b-info">${esc(op.role)}</span></td>
      <td>${op.expires_at ? fmtDate(op.expires_at,true) : 'دائم'}</td>
      <td>${op.is_active ? '<span class="badge b-ok">نشط</span>' : '<span class="badge b-bad">موقوف</span>'}</td>
      <td><div class="actions"><button class="btn btn-sm ${op.is_active?'btn-danger':'btn-ok'}" onclick="toggleOperatorStatus(${Number(op.id)}, ${!op.is_active})">${op.is_active?'إيقاف':'تفعيل'}</button><button class="btn btn-sm btn-ghost" onclick="changeOperatorPassword(${Number(op.id)})"><i class="fa-solid fa-key"></i> كلمة المرور</button><button class="btn btn-sm btn-danger" onclick="deleteOperator(${Number(op.id)})"><i class="fa-solid fa-trash"></i></button></div></td></tr>`).join('')
      : emptyRow(5,'fa-user-shield','لا يوجد مشغلون');
  }catch(e){}
}
async function addOperator(e){
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector('button[type=submit]'); setBusy(btn,true);
  try{
    const json = await api('/operators','POST',{
      name:$('opName').value.trim(), password:$('opPass').value, role:$('opRole').value, operator_name:state.operator });
    if(json.success){ toast('تم إنشاء حساب المشغل'); $('opName').value=''; $('opPass').value=''; fetchOperators(); }
    else toast(json.message || 'تعذّر إنشاء الحساب','err');
  }catch(err){ toast('خطأ في الاتصال بالسيرفر','err'); }
  finally{ setBusy(btn,false); }
}
async function changeOperatorPassword(id){
  const v = await formBox('تغيير كلمة المرور', [{ label:'كلمة المرور الجديدة (6 أحرف على الأقل)', type:'password' }]);
  if(!v) return;
  if(v[0].length < 6){ toast('كلمة المرور قصيرة (6 أحرف على الأقل)','warn'); return; }
  try{
    const j = await api('/operators/password','POST',{ id, password: v[0], operator_name: state.operator });
    j.success ? toast('تم تغيير كلمة المرور') : toast(j.message || 'تعذّر التغيير','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function deleteOperator(id){
  if(!await confirmBox('سيتم حذف حساب المشغل نهائياً.','حذف مشغل')) return;
  try{
    const j = await api('/operators/' + id,'DELETE',{ operator_name: state.operator });
    if(j.success !== false){ toast('تم حذف المشغل'); fetchOperators(); } else toast(j.message || 'تعذّر الحذف','err');
  }catch(e){ toast(opErr(e),'err'); }
}
async function toggleOperatorStatus(id, isActive){
  try{
    await api('/operators/toggle','POST',{ id, is_active:isActive, operator_name:state.operator });
    toast(isActive ? 'تم تفعيل المشغل' : 'تم إيقاف المشغل'); fetchOperators();
  }catch(e){ toast('خطأ في الاتصال بالسيرفر','err'); }
}

/* ---------- Notifications ---------- */
const notifSel = new Set();
function notifTargetUi(){
  const codes = $('notifTarget').value === 'codes';
  $('notifPick').hidden = !codes;
  $('notifAtWrap').hidden = $('notifWhen').value !== 'later';
  if(codes){ $('notifPickList').innerHTML = '<div class="empty">جارٍ تحميل العملاء…</div>'; ensureCodes().then(renderNotifPick).catch(() => {}); }
}
function notifPickFiltered(){
  const q = $('notifPickSearch').value.trim().toLowerCase();
  return (state.codes || []).filter(c => !q || [c.code, c.customer_name, c.customer_phone].some(v => String(v || '').toLowerCase().includes(q)));
}
const NOTIF_SHOW = 200;
function renderNotifPick(){
  const list = notifPickFiltered();
  $('notifPickList').innerHTML = list.length ? list.slice(0, NOTIF_SHOW).map(c => {
    const id = Number(c.id), k = codeKind(c);
    return `<label class="nsel-row"><input type="checkbox" ${notifSel.has(id) ? 'checked' : ''} onchange="notifPickToggle(${id},this.checked)"><b>${esc(c.customer_name || 'بدون اسم')}</b><code class="hint">${esc(c.code)}</code><small>${k === 'blocked' ? 'محظور' : k === 'expired' ? 'منتهي' : 'نشط'}</small></label>`;
  }).join('') + (list.length > NOTIF_SHOW ? '<div class="hint" style="padding:8px 12px">يظهر أول ' + NOTIF_SHOW + ' نتيجة من ' + list.length + ' — استعمل البحث لتضييقها.</div>' : '')
    : '<div class="empty">لا نتائج</div>';
  $('notifSelCount').textContent = notifSel.size;
}
function notifPickToggle(id, on){ on ? notifSel.add(id) : notifSel.delete(id); $('notifSelCount').textContent = notifSel.size; }
function notifPickAll(on){
  notifPickFiltered().slice(0, NOTIF_SHOW).forEach(c => on ? notifSel.add(Number(c.id)) : notifSel.delete(Number(c.id)));
  renderNotifPick();
}
async function sendNotification(){
  const title = $('notifTitle').value.trim(), body = $('notifBody').value.trim();
  if(!title || !body){ toast('أدخل العنوان والمحتوى','warn'); return; }
  const targeted = $('notifTarget').value === 'codes', later = $('notifWhen').value === 'later';
  if(targeted && !notifSel.size){ toast('اختر عميلاً واحداً على الأقل','warn'); return; }
  let send_at;
  if(later){
    const v = $('notifAt').value, d = v ? new Date(v) : null;
    if(!d || isNaN(d)){ toast('حدّد تاريخ ووقت الإرسال','warn'); return; }
    if(d.getTime() < Date.now() + 60000){ toast('وقت الجدولة يجب أن يكون في المستقبل','warn'); return; }
    send_at = d.toISOString();
  }
  const who = targeted ? notifSel.size + ' عميل محدد' : 'جميع الأجهزة المستهدفة';
  if(!await confirmBox('سيتم ' + (later ? 'جدولة هذا الإشعار في ' + new Date(send_at).toLocaleString('ar-TN') + ' ل' : 'إرسال هذا الإشعار إلى ') + who + '.', later ? 'جدولة إشعار' : 'إرسال إشعار')) return;
  try{
    const payload = { title, body, operator_name: state.operator };
    if(send_at) payload.send_at = send_at;
    if(targeted) payload.target_codes = [...notifSel];
    const json = await api('/notifications','POST',payload);
    if(json.success){
      toast(later ? 'تمت جدولة الإشعار' : 'تم إرسال الإشعار'); fetchNotifications();
      $('notifTitle').value = ''; $('notifBody').value = ''; $('notifAt').value = '';
      notifSel.clear(); $('notifTarget').value = 'all'; $('notifWhen').value = 'now'; notifTargetUi();
    } else toast(json.message || 'تعذّر الإرسال','err');
  }catch(e){ toast('خطأ في الاتصال بالسيرفر','err'); }
}

async function fetchNotifications(){
  try{
    const json = await api('/notifications');
    if(!json.success) return;
    $('notifTable').innerHTML = json.data.length ? json.data.map(n => {
      const t = Array.isArray(n.target_codes) ? n.target_codes.length : 0;
      return `<tr>
      <td><b>${esc(n.title)}</b></td><td>${esc(n.body)}</td>
      <td>${t ? '<span class="badge b-info">' + t + ' عميل</span>' : '<span class="hint">الكل</span>'}</td>
      <td>${n.pending ? '<span class="badge b-warn">مجدولة</span> ' : ''}${fmtDate(n.send_at || n.created_at)}</td>
      <td><button class="btn btn-sm btn-danger" onclick="deleteNotification(${Number(n.id)})" title="${n.pending ? 'إلغاء الجدولة' : 'حذف'}"><i class="fa-solid fa-trash"></i></button></td></tr>`;
    }).join('') : emptyRow(5,'fa-bell-slash','لا توجد إشعارات مرسلة');
  }catch(e){}
}
async function deleteNotification(id){
  if(!await confirmBox('سيتم حذف هذا الإشعار نهائياً (وإن كان مجدولاً فلن يُرسل).','حذف إشعار')) return;
  try{
    const j = await api('/notifications/' + id,'DELETE',{ operator_name: state.operator });
    if(j.success !== false){ toast('تم الحذف'); fetchNotifications(); } else toast(j.message || 'تعذّر الحذف','err');
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- Watch stats ---------- */
const fmtMin = m => m >= 60 ? Math.floor(m / 60) + ' س' + (m % 60 ? ' ' + (m % 60) + ' د' : '') : m + ' د';
async function fetchWatchStats(){
  const box = $('watchBody'); if(!box) return;
  try{
    const j = await api('/admin/watch-stats?days=' + $('watchDays').value);
    if(!j.success){ box.innerHTML = '<div class="hint">' + esc(j.message || 'تعذّر تحميل الإحصاءات') + '</div>'; return; }
    const d = j.data;
    if(!d.total_views && !d.total_minutes){ box.innerHTML = '<div class="empty"><i class="fa-solid fa-chart-simple"></i><b>لا توجد بيانات بعد</b>تبدأ الإحصاءات بالتجمّع مع نبضات التطبيق (قد تتأخر دقيقة).</div>'; return; }
    const maxM = Math.max(1, ...d.top.map(t => t.minutes)), maxH = Math.max(1, ...d.hours.map(x => x.minutes));
    const peak = d.hours.reduce((a, b) => b.minutes > a.minutes ? b : a, d.hours[0]);
    const pad = h => String(h).padStart(2, '0');
    box.innerHTML = `<div class="hint" style="margin-bottom:12px">إجمالي المشاهدة: <b>${fmtMin(d.total_minutes)}</b> · مرات التشغيل: <b>${d.total_views}</b> · قنوات شُوهدت: <b>${d.channels_count}</b> · ذروة المشاهدة: <b>${pad(peak.h)}:00 – ${pad((peak.h + 1) % 24)}:00</b> (توقيت تونس)</div>
      <h4 style="margin:6px 0 10px">أكثر القنوات مشاهدة</h4>
      ${d.top.map((t, i) => `<div style="display:flex;align-items:center;gap:10px;margin:6px 0"><span class="hint" style="width:26px">${i + 1}</span><span style="width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(t.channel)}">${esc(t.channel)}</span><div style="flex:1;height:16px;border-radius:6px;background:rgba(127,127,127,.15);overflow:hidden"><div style="width:${t.minutes / maxM * 100}%;height:100%;background:#ff2d55"></div></div><b style="min-width:120px;text-align:left;font-size:12.5px">${fmtMin(t.minutes)} · ${t.views} مرة</b></div>`).join('')}
      <h4 style="margin:22px 0 10px">أوقات الذروة (دقائق المشاهدة حسب الساعة)</h4>
      <div class="hbars">${d.hours.map(x => `<div class="hbar ${x.h === peak.h ? 'peak' : ''}" title="${pad(x.h)}:00 — ${fmtMin(x.minutes)} · ${x.views} مرة"><i style="height:${x.minutes / maxH * 100}%"></i></div>`).join('')}</div>
      <div class="hlabels">${d.hours.map(x => `<span>${x.h % 3 === 0 ? pad(x.h) : ''}</span>`).join('')}</div>`;
  }catch(e){ box.innerHTML = '<div class="hint">' + esc(opErr(e)) + '</div>'; }
}

/* ---------- Channel ordering (drag & drop) ---------- */
let chDrag = null, chSortCat = '';
function chSortNum(){ [...$('chSortList').children].forEach((li, i) => { li.querySelector('.num').textContent = i + 1; }); }
function openChSort(){
  const cat = $('channelCatFilter').value;
  if(!cat){ toast('اختر تصنيفاً من القائمة أولاً لترتيب قنواته','warn'); return; }
  const list = state.channels.filter(c => (c.category || 'عامة') === cat);
  if(list.length < 2){ toast('لا توجد قنوات كافية للترتيب في هذا التصنيف','warn'); return; }
  chSortCat = cat;
  $('chSortTitle').textContent = 'ترتيب قنوات «' + cat + '» (' + list.length + ')';
  $('chSortList').innerHTML = list.map(c => `<li class="sortrow" draggable="true" data-id="${Number(c.id)}"><span class="grip"><i class="fa-solid fa-grip-vertical"></i></span><span class="num"></span><span class="nm" title="${esc(c.name)}">${esc(c.name)}</span><button class="btn btn-ghost btn-sm" data-mv="top" title="إلى الأعلى"><i class="fa-solid fa-angles-up"></i></button><button class="btn btn-ghost btn-sm" data-mv="up" title="أعلى"><i class="fa-solid fa-chevron-up"></i></button><button class="btn btn-ghost btn-sm" data-mv="down" title="أسفل"><i class="fa-solid fa-chevron-down"></i></button></li>`).join('');
  $('chSortPanel').style.display = 'block'; chSortNum();
  $('chSortPanel').scrollIntoView({ behavior:'smooth', block:'nearest' });
}
function closeChSort(){ $('chSortPanel').style.display = 'none'; $('chSortList').innerHTML = ''; }
function chSortAlpha(){
  const ul = $('chSortList');
  [...ul.children].sort((a, b) => a.querySelector('.nm').textContent.localeCompare(b.querySelector('.nm').textContent, undefined, { numeric:true, sensitivity:'base' })).forEach(li => ul.appendChild(li));
  chSortNum();
}
async function saveChSort(){
  const ids = [...$('chSortList').children].map(li => Number(li.dataset.id));
  if(!ids.length) return;
  const btn = $('chSortSave'); setBusy(btn, true);
  try{
    const j = await api('/channels/reorder','POST',{ ids, category: chSortCat, operator_name: state.operator }, 120000);
    if(j.success){ toast('تم حفظ ترتيب ' + (j.updated || ids.length) + ' قناة'); closeChSort(); fetchChannels(); }
    else toast(j.message || 'تعذّر حفظ الترتيب','err');
  }catch(e){ toast(opErr(e),'err'); }
  finally{ setBusy(btn, false); }
}
(function(){
  const ul = $('chSortList'), clr = () => ul.querySelectorAll('.over-top,.over-bot').forEach(x => x.classList.remove('over-top','over-bot'));
  ul.addEventListener('click', e => {
    const b = e.target.closest('button[data-mv]'); if(!b) return;
    const li = b.closest('li'), mv = b.dataset.mv;
    if(mv === 'top') ul.prepend(li);
    else if(mv === 'up' && li.previousElementSibling) ul.insertBefore(li, li.previousElementSibling);
    else if(mv === 'down' && li.nextElementSibling) ul.insertBefore(li.nextElementSibling, li);
    chSortNum(); li.scrollIntoView({ block:'nearest' });
  });
  ul.addEventListener('dragstart', e => {
    chDrag = e.target.closest('li'); if(!chDrag) return;
    chDrag.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move';
    try{ e.dataTransfer.setData('text/plain', chDrag.dataset.id); }catch(_){}
  });
  ul.addEventListener('dragover', e => {
    if(!chDrag) return; e.preventDefault(); clr();
    const li = e.target.closest('li'); if(!li || li === chDrag) return;
    const r = li.getBoundingClientRect();
    li.classList.add(e.clientY > r.top + r.height / 2 ? 'over-bot' : 'over-top');
  });
  ul.addEventListener('drop', e => {
    if(!chDrag) return; e.preventDefault();
    const li = e.target.closest('li');
    if(li && li !== chDrag){ const r = li.getBoundingClientRect(); ul.insertBefore(chDrag, e.clientY > r.top + r.height / 2 ? li.nextElementSibling : li); }
    chSortNum();
  });
  ul.addEventListener('dragend', () => { if(chDrag) chDrag.classList.remove('dragging'); chDrag = null; clr(); });
})();

/* ---------- Audit ---------- */
let auditPage = 1;
async function fetchAuditLogs(){
  try{
    const json = await api('/audit-logs');
    if(!json.success) return;
    state.audit = json.data;
    renderAudit();
    $('recentFeed').innerHTML = json.data.length ? json.data.slice(0,6).map(l => `<div class="feed-item">
      <div class="feed-ico"><i class="fa-solid fa-bolt"></i></div>
      <div><b>${esc(l.details || l.action_type)}</b><span>${esc(l.operator_name || 'Master Admin')} · ${fmtDate(l.created_at)}</span></div></div>`).join('')
      : '<div class="empty"><i class="fa-solid fa-inbox"></i>لا توجد عمليات بعد</div>';
  }catch(e){}
}
function renderAudit(reset){
  if(reset === true) auditPage = 1;
  const all = state.audit || [], PAGE = 50;
  const fill = (el, vals, label) => { const keep = el.value; el.innerHTML = '<option value="">' + label + '</option>' + vals.map(v => '<option value="' + esc(v) + '">' + esc(v) + '</option>').join(''); el.value = keep; };
  const uniq = a => [...new Set(a)].filter(Boolean);
  fill($('auditOp'), uniq(all.map(l => l.operator_name || 'Master Admin')), 'كل المشغلين');
  fill($('auditAct'), uniq(all.map(l => l.action_type)), 'كل العمليات');
  const op = $('auditOp').value, act = $('auditAct').value, day = $('auditDay').value;
  const list = all.filter(l => (!op || (l.operator_name || 'Master Admin') === op) && (!act || l.action_type === act) &&
    (!day || new Date(l.created_at).toLocaleDateString('sv-SE') === day));
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  if(auditPage > pages) auditPage = pages;
  $('auditTable').innerHTML = list.length ? list.slice((auditPage - 1) * PAGE, auditPage * PAGE).map(l => `<tr>
    <td>${esc(l.operator_name || 'Master Admin')}</td>
    <td><span class="badge b-info">${esc(l.action_type)}</span></td>
    <td>${esc(l.details)}</td>
    <td>${fmtDate(l.created_at)}</td></tr>`).join('') : emptyRow(4,'fa-clock-rotate-left','لا نتائج');
  $('auditPager').innerHTML = pages > 1
    ? `<button class="btn btn-ghost btn-sm" ${auditPage<=1?'disabled':''} onclick="auditPage--;renderAudit()">السابق</button><span class="hint">صفحة ${auditPage} من ${pages} — ${list.length} عملية</span><button class="btn btn-ghost btn-sm" ${auditPage>=pages?'disabled':''} onclick="auditPage++;renderAudit()">التالي</button>` : '';
}
async function fetchLive(){
  try{
    const j = await api('/admin/live');
    if(!j.success) return;
    $('liveCount').textContent = j.data.active + ' جهاز';
    $('liveFeed').innerHTML = j.data.channels.length ? j.data.channels.map(c => `<div class="feed-item"><div class="feed-ico"><i class="fa-solid fa-tv"></i></div><div><b>${esc(c.name)}</b><span>${c.count} جهاز</span></div></div>`).join('')
      : '<div class="empty"><i class="fa-solid fa-tv"></i>لا أحد يشاهد الآن</div>';
    fetchLiveConnections();
  }catch(e){}
}
const isPrivIP = ip => /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(ip || '') || /^(::1|f[cd][0-9a-f]{2}:|fe80:)/i.test(ip || '');
const flagEmoji = cc => /^[A-Za-z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '';
function agoText(t){
  const s = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 1000));
  if(isNaN(s)) return '—';
  if(s < 10) return 'الآن';
  if(s < 60) return 'منذ ' + s + ' ث';
  return 'منذ ' + Math.floor(s / 60) + ' د';
}
const liveBlocked = new Set();
async function liveDevAction(btn, op){
  const code_id = Number(btn.dataset.code), device_id = btn.dataset.dev, key = code_id + ':' + device_id;
  try{
    if(op === 'block'){
      if(!await confirmBox('سيتم حظر هذا الجهاز ومنعه من المشاهدة.','حظر جهاز')) return;
      const j = await api('/admin/device-block','POST',{ code_id, device_id, blocked:true, operator_name: state.operator });
      if(j.success){ liveBlocked.add(key); toast('تم حظر الجهاز'); } else toast(j.message || 'تعذّر الحظر','err');
    } else if(op === 'unblock'){
      const j = await api('/admin/device-block','POST',{ code_id, device_id, blocked:false, operator_name: state.operator });
      if(j.success){ liveBlocked.delete(key); toast('تم رفع الحظر'); } else toast(j.message || 'تعذّر رفع الحظر','err');
    } else {
      if(!await confirmBox('سيتم إزالة هذا الجهاز من الكود، ويمكن لجهاز آخر أخذ مكانه.','إزالة جهاز')) return;
      const j = await api('/admin/device-remove','POST',{ code_id, device_id, operator_name: state.operator });
      j.success ? toast('تمت إزالة الجهاز') : toast(j.message || 'تعذّرت العملية','err');
    }
    fetchLiveConnections();
  }catch(e){ toast(opErr(e),'err'); }
}
async function fetchLiveConnections(){
  const tb = $('liveDevicesTable'); if(!tb) return;
  try{
    const j = await api('/admin/live-connections');
    if(!j.success) throw new Error(j.message || 'تعذّر تحميل الأجهزة');
    const data = j.data || [];
    // كود مشترك: نفس الكود متصل الآن من أكثر من IP عام
    const byCode = {};
    data.forEach(d => { if(d.ip && !isPrivIP(d.ip)) (byCode[d.user] = byCode[d.user] || new Set()).add(d.ip); });
    const shared = new Set(Object.keys(byCode).filter(k => byCode[k].size > 1));
    let al = $('liveAlert');
    if(!al){ al = document.createElement('div'); al.id = 'liveAlert'; al.className = 'lv-alert'; tb.closest('.table-wrap').before(al); }
    al.hidden = !shared.size;
    al.innerHTML = shared.size ? '<i class="fa-solid fa-triangle-exclamation"></i> تنبيه: ' + shared.size + ' كود متصل من أكثر من عنوان IP في نفس الوقت (احتمال مشاركة الاشتراك): ' + [...shared].map(k => '<code>' + esc(k) + '</code>').join('، ') : '';
    tb.innerHTML = data.length ? data.map(d => {
      const priv = isPrivIP(d.ip);
      const place = [d.city, d.country_code].filter(Boolean).join(' / ');
      const flag = flagEmoji(d.country_code);
      const na = priv ? '<span class="lv-na" title="IP داخلي: لا يمكن تحديد الموقع">غير متاح</span>' : '<span class="lv-na">—</span>';
      const acts = d.code_id && d.device_id
        ? `<div class="lv-acts">${liveBlocked.has(d.code_id + ':' + d.device_id) ? `<button class="btn btn-sm btn-ok" data-code="${Number(d.code_id)}" data-dev="${esc(d.device_id)}" onclick="liveDevAction(this,'unblock')" title="فك الحظر"><i class="fa-solid fa-unlock"></i> فك الحظر</button>` : `<button class="btn btn-sm btn-danger" data-code="${Number(d.code_id)}" data-dev="${esc(d.device_id)}" onclick="liveDevAction(this,'block')" title="حظر الجهاز"><i class="fa-solid fa-ban"></i></button>`}<button class="btn btn-sm btn-ghost" data-code="${Number(d.code_id)}" data-dev="${esc(d.device_id)}" onclick="liveDevAction(this,'remove')" title="إزالة الجهاز"><i class="fa-solid fa-xmark"></i></button></div>`
        : '<span class="lv-na">—</span>';
      return `<tr>
        <td><div class="lv-cust"><b class="${d.customer_name ? '' : 'muted'}">${esc(d.customer_name || 'بدون اسم')}</b>${d.user ? `<span class="lv-code">${esc(d.user)}</span>` : ''}${shared.has(d.user) ? '<span class="lv-share" title="هذا الكود متصل من أكثر من IP"><i class="fa-solid fa-people-arrows"></i>مشترك؟</span>' : ''}</div></td>
        <td><span class="lv-dev"><i class="fa-solid fa-mobile-screen-button"></i>${esc(d.device_name || '—')}</span></td>
        <td>${d.stream ? `<span class="lv-ch"><i class="fa-solid fa-tv"></i>${esc(d.stream)}</span>` : '<span class="lv-na">غير محدد</span>'}</td>
        <td><span class="lv-ip">${esc(d.ip || '—')}${priv ? '<span class="lv-priv" title="عنوان داخلي (Private IP): السيرفر لا يرى الـ IP العام للجهاز">داخلي</span>' : ''}</span></td>
        <td>${place ? `<span class="lv-loc">${flag ? `<span>${flag}</span>` : ''}${esc(place)}</span>` : na}</td>
        <td>${d.isp ? esc(d.isp) : na}</td>
        <td>${d.at ? `<div class="lv-time"><b>${agoText(d.at)}</b><small>${esc(new Date(d.at).toLocaleString('fr-FR'))}</small></div>` : '—'}</td>
        <td>${acts}</td></tr>`;
    }).join('') : '<tr><td colspan="8"><div class="empty">لا توجد أجهزة نشطة خلال آخر 5 دقائق</div></td></tr>';
  }catch(e){ tb.innerHTML = `<tr><td colspan="8" class="hint">${esc(e.message || 'تعذّر تحميل الأجهزة')}</td></tr>`; }
}
// مصادر VOD المدمجة في نسخة التطبيق. أضف أي مصدر جديد هنا بعد دمج Extractor الخاص به في Flutter.
const SUPPORTED_STREAM_SOURCES = { vixsrc: { name: 'VixSrc', description: 'أفلام ومسلسلات عبر TMDB', languages: ['en','it','es','fr'] } };
let streamSourcesState = { providers: [{ id: 'vixsrc', enabled: true, language: 'en', priority: 10 }], fallback_existing: true };
function normalizeStreamSources(input){
  const raw = input && Array.isArray(input.providers) ? input.providers : streamSourcesState.providers;
  const seen = new Set();
  const providers = raw.filter(x => x && SUPPORTED_STREAM_SOURCES[x.id] && !seen.has(x.id) && (seen.add(x.id), true)).map((x,i) => ({
    id: x.id, enabled: x.enabled !== false,
    language: SUPPORTED_STREAM_SOURCES[x.id].languages.includes(String(x.language || 'en').toLowerCase()) ? String(x.language || 'en').toLowerCase() : 'en',
    priority: Number.isFinite(Number(x.priority)) ? Math.max(1, Math.min(100, Math.round(Number(x.priority)))) : (i+1)*10
  })).sort((a,b) => a.priority-b.priority);
  return { providers, fallback_existing: !input || input.fallback_existing !== false };
}
function loadStreamSourcesConfig(config){ streamSourcesState = normalizeStreamSources(config || streamSourcesState); $('streamFallback').checked = streamSourcesState.fallback_existing; renderStreamSources(); }
function getStreamSourcesConfig(){
  const providers = streamSourcesState.providers.map((p,i) => ({...p, priority:(i+1)*10}));
  return { providers, fallback_existing: $('streamFallback').checked };
}
function renderStreamSources(){
  const box = $('streamSourcesList'); if(!box) return;
  const list = streamSourcesState.providers;
  if(!list.length){ box.innerHTML = '<div class="hint" style="padding:12px;border:1px dashed var(--border,#34394f);border-radius:10px">لا توجد مصادر مضافة حالياً. اختر مصدراً مدعوماً من القائمة أعلاه.</div>'; return; }
  box.innerHTML = list.map((p,i) => { const meta=SUPPORTED_STREAM_SOURCES[p.id]; return `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;padding:12px;border:1px solid var(--border,#34394f);border-radius:10px;margin-top:8px">
    <div style="flex:1;min-width:170px"><b>${esc(meta.name)}</b><div class="hint">${esc(meta.description)} · الأولوية ${i+1}</div></div>
    <label style="display:flex;gap:7px;align-items:center"><input type="checkbox" ${p.enabled?'checked':''} onchange="setStreamSourceEnabled('${p.id}',this.checked)"> مفعّل</label>
    <select class="input" style="width:95px" aria-label="لغة المصدر" onchange="setStreamSourceLanguage('${p.id}',this.value)">${meta.languages.map(l=>`<option value="${l}" ${p.language===l?'selected':''}>${l.toUpperCase()}</option>`).join('')}</select>
    <button class="btn btn-ghost btn-sm" title="رفع الأولوية" aria-label="رفع الأولوية" onclick="moveStreamSource('${p.id}',-1)" ${i===0?'disabled':''}><i class="fa-solid fa-arrow-up"></i></button>
    <button class="btn btn-ghost btn-sm" title="خفض الأولوية" aria-label="خفض الأولوية" onclick="moveStreamSource('${p.id}',1)" ${i===list.length-1?'disabled':''}><i class="fa-solid fa-arrow-down"></i></button>
    <button class="btn btn-warn btn-sm" onclick="removeStreamSource('${p.id}')"><i class="fa-solid fa-trash"></i> إزالة</button>
  </div>`; }).join('');
}
function addStreamSource(){ const id=$('streamSourceAdd').value; if(!SUPPORTED_STREAM_SOURCES[id]) return; if(streamSourcesState.providers.some(p=>p.id===id)){ toast('هذا المصدر مضاف بالفعل','warn'); return; } streamSourcesState.providers.push({id,enabled:true,language:'en',priority:(streamSourcesState.providers.length+1)*10}); renderStreamSources(); }
function setStreamSourceEnabled(id,enabled){ const p=streamSourcesState.providers.find(x=>x.id===id); if(p) p.enabled=!!enabled; }
function setStreamSourceLanguage(id,language){ const p=streamSourcesState.providers.find(x=>x.id===id); if(p && SUPPORTED_STREAM_SOURCES[id].languages.includes(language)) p.language=language; }
function moveStreamSource(id,delta){ const i=streamSourcesState.providers.findIndex(x=>x.id===id), j=i+delta; if(i<0||j<0||j>=streamSourcesState.providers.length) return; const a=streamSourcesState.providers; [a[i],a[j]]=[a[j],a[i]]; a.forEach((p,n)=>p.priority=(n+1)*10); renderStreamSources(); }
function removeStreamSource(id){ streamSourcesState.providers=streamSourcesState.providers.filter(p=>p.id!==id); renderStreamSources(); }
async function saveStreamSources(){ await saveAppConfig(); }

async function fetchAppConfig(){
  if($('cfgApiUrl')) $('cfgApiUrl').value = API_URL;
  try{
    const j = await api('/app-config');
    if(!j.success) return;
    $('cfgMaint').checked = !!j.data.maintenance; $('cfgMaintMsg').value = j.data.maintenance_message || '';
    $('cfgWelcome').value = j.data.welcome_message || ''; $('cfgMinVer').value = j.data.min_version || '';
    $('cfgLatest').value = j.data.latest_version || ''; $('cfgUpdUrl').value = j.data.update_url || ''; $('cfgUpdNotes').value = j.data.update_notes || '';
    $('cfgSecMode').value = j.data.sec_mode || 'report'; $('cfgSecVpn').checked = j.data.sec_block_vpn === 'true' || j.data.sec_block_vpn === true; $('cfgSecCert').value = j.data.sec_cert_sha256 || '';
    loadStreamSourcesConfig(j.data.stream_sources);
  }catch(e){}
}
async function loadDiag(){
  const box = $('diagBox'); box.textContent = 'جارٍ التحميل…';
  try{
    const j = await api('/admin/diagnostics');
    if(!j.success){ box.textContent = j.message || 'تعذّر التحميل'; return; }
    if(j.enabled === false){ box.textContent = 'الجداول غير موجودة بعد — نفّذ ops.sql في Supabase.'; return; }
    if(!j.groups.length){ box.textContent = 'لا توجد أخطاء مسجّلة 🎉'; return; }
    const tl = { player: 'تشغيل', network: 'شبكة', error: 'تطبيق', security: 'أمان' };
    box.innerHTML = '<div class="hint" style="margin-bottom:6px">آخر ' + j.total + ' تقرير</div>' + j.groups.map(g =>
      '<div style="padding:8px 0;border-top:1px solid var(--border,#2a2f45)">' +
      '<div><b>' + esc(tl[g.type] || g.type) + '</b> · ' + esc(g.message || '(بلا نص)') + '</div>' +
      '<div class="hint">' + g.count + ' مرة · ' + g.devices + ' جهاز · إصدارات: ' + esc((g.versions || []).join(', ') || '—') + ' · آخر ظهور: ' + esc(String(g.last || '').slice(0, 16).replace('T', ' ')) + '</div>' +
      ((g.stack || (g.context && Object.keys(g.context).length)) ? '<details><summary class="hint">التفاصيل</summary><pre style="white-space:pre-wrap;direction:ltr;font-size:11px;max-height:160px;overflow:auto">' + esc((g.context && Object.keys(g.context).length ? JSON.stringify(g.context, null, 1) + '\n' : '') + (g.stack || '')) + '</pre></details>' : '') + '</div>'
    ).join('');
  }catch(e){ box.textContent = 'تعذّر التحميل'; }
}
async function clearDiag(){
  if(!confirm('مسح كل تقارير الأخطاء؟')) return;
  try{ const j = await api('/admin/diagnostics','DELETE'); j.success ? (toast('تم المسح'), loadDiag()) : toast(j.message || 'تعذّر المسح','err'); }catch(e){ toast('تعذّر المسح','err'); }
}
async function saveAppConfig(){
  try{
    const j = await api('/admin/app-config','PUT',{ maintenance: $('cfgMaint').checked, maintenance_message: $('cfgMaintMsg').value.trim(),
      welcome_message: $('cfgWelcome').value.trim(), min_version: $('cfgMinVer').value.trim(),
      latest_version: $('cfgLatest').value.trim(), update_url: $('cfgUpdUrl').value.trim(), update_notes: $('cfgUpdNotes').value.trim(),
      sec_mode: $('cfgSecMode').value, sec_block_vpn: $('cfgSecVpn').checked, sec_cert_sha256: $('cfgSecCert').value.trim(), stream_sources: getStreamSourcesConfig(), operator_name: state.operator });
    j.success ? toast('تم حفظ الإعدادات') : toast(j.message || 'تعذّر الحفظ (تأكد من تنفيذ SQL)','err');
  }catch(e){ toast(opErr(e),'err'); }
}
const RESTORE_ORDER = [['categories','التصنيفات'],['plans','الباقات'],['activation_codes','الأكواد'],['code_devices','أجهزة الأكواد'],['code_payments','مدفوعات الأكواد'],['channels','القنوات'],['matches_schedule','المباريات'],['system_notifications','الإشعارات'],['channel_reports','بلاغات القنوات'],['app_settings','إعدادات التطبيق']];
async function restoreBackup(inp){
  const file = inp.files && inp.files[0]; inp.value = '';
  if(!file) return;
  let obj;
  try{ obj = JSON.parse(await file.text()); }catch(e){ toast('الملف ليس JSON صالحاً','err'); return; }
  const src = (obj && obj.data) || obj || {}, tabs = src.tables || src;
  const avail = RESTORE_ORDER.filter(([k]) => Array.isArray(tabs[k]) && tabs[k].length);
  if(!avail.length){ toast('لم أجد بيانات قابلة للاسترجاع في هذا الملف','err'); return; }
  const extra = '<div class="hint" style="margin:4px 0 8px">النسخة بتاريخ: ' + esc(src.exported_at ? fmtDate(src.exported_at) : 'غير معروف') + '. الاسترجاع يدمج الصفوف (يحدّث الموجود ويضيف المفقود) ولا يحذف شيئاً. حسابات المشغلين لا تُسترجع.</div>' +
    avail.map(([k, l]) => '<label class="nsel-row" style="border:none"><input type="checkbox" name="rstTbl" value="' + k + '" checked> ' + esc(l) + ' <small>' + tabs[k].length + ' صف</small></label>').join('');
  const v = await formBox('استرجاع نسخة احتياطية', [{ label:'للتأكيد اكتب كلمة: استرجاع', value:'' }], 'بدء الاسترجاع', extra);
  if(!v) return;
  const chosen = [...document.querySelectorAll('#formBody input[name=rstTbl]:checked')].map(x => x.value);
  if(v[0].trim() !== 'استرجاع'){ toast('لم يتم التأكيد، أُلغيت العملية','warn'); return; }
  if(!chosen.length){ toast('لم تختر أي جدول','warn'); return; }
  const btn = $('restoreBtn'); btn.disabled = true;
  let ok = 0, bad = 0, firstErr = '';
  try{
    const st = await api('/admin/restore-chunk','POST',{ note: 'بدء استرجاع نسخة: ' + chosen.join('، ') });
    if(!st.success) throw new Error(st.message || 'للمدير فقط');
    for(const [k, l] of RESTORE_ORDER){
      if(!chosen.includes(k)) continue;
      const rows = tabs[k];
      for(let i = 0; i < rows.length; i += 300){
        btn.innerHTML = '<span class="spin"></span> ' + l + ' ' + Math.min(i + 300, rows.length) + '/' + rows.length;
        const j = await api('/admin/restore-chunk','POST',{ table: k, rows: rows.slice(i, i + 300) }, 120000);
        if(!j.success) throw new Error(j.message || ('فشل استرجاع ' + l));
        ok += j.ok || 0; bad += j.failed || 0; if(j.error && !firstErr) firstErr = j.error;
      }
    }
    await api('/admin/restore-chunk','POST',{ note: 'انتهى الاسترجاع: ' + ok + ' صف ناجح، ' + bad + ' فاشل' });
    toast('تم استرجاع ' + ok + ' صف' + (bad ? ' — تعذّر ' + bad + (firstErr ? ' (' + firstErr + ')' : '') : ''), bad ? 'warn' : undefined);
    loadAll();
  }catch(e){ toast(e && e.message && !/^HTTP|fetch|aborted/i.test(e.message) ? e.message : opErr(e),'err'); }
  finally{ btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-upload"></i> استرجاع نسخة'; }
}
async function downloadBackup(){
  try{
    const j = await api('/admin/backup');
    if(!j.success){ toast(j.message || 'تعذّر إنشاء النسخة','err'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(j.data, null, 2)], { type:'application/json' }));
    a.download = 'hatv-backup-' + new Date().toISOString().slice(0,10) + '.json'; a.click(); URL.revokeObjectURL(a.href);
    toast('تم تنزيل النسخة الاحتياطية');
  }catch(e){ toast(opErr(e),'err'); }
}

/* ---------- Auto logout (idle) ---------- */
const IDLE_MS = 30 * 60 * 1000; let lastActive = Date.now();
['click','keydown','mousemove','touchstart','scroll'].forEach(ev => window.addEventListener(ev, () => { lastActive = Date.now(); }, { passive:true }));
setInterval(() => {
  if(state.token && Date.now() - lastActive > IDLE_MS){ doLogout(); toast('تم تسجيل الخروج تلقائياً بسبب عدم النشاط','warn'); }
}, 60000);

/* ---------- Restore session ---------- */
try{ const sv = JSON.parse(sessionStorage.getItem('hatv_sess') || 'null'); if(sv && sv.name && sv.token){ state.token = sv.token; enterDashboard(sv.name, !!sv.isMaster, sv.role); } }catch(e){}
