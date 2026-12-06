/* BSI Workload Portal - all processing happens in the browser. Nothing is uploaded. */
'use strict';
const REF = window.__REF__;
const M = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const ST = ['Done','Booked','Unbooked'], SC = {Done:'var(--s1)',Booked:'var(--s2)',Unbooked:'var(--s3)'};
const PCR = ['UK','APAC','CE','IMETA','AMERICAS'];
const REQUIRED = ['SMO','Status','Op start date','Op days in period','Country','Role','Assignee type'];
const $ = id => document.getElementById(id);
const fmt = v => (+v||0).toLocaleString('en-GB',{maximumFractionDigits:1});
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const tcase = s => String(s||'').toLowerCase().replace(/\b\w/g, c => c.toUpperCase()).trim();
const DAY = 864e5;

/* ------------------------------------------------------------------ helpers */
function parseDate(v){
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(v) ? null : new Date(v.getFullYear(), v.getMonth(), v.getDate());
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * DAY));
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/))) return new Date(+m[3], +m[2]-1, +m[1]);
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return new Date(+m[1], +m[2]-1, +m[3]);
  const d = new Date(s); return isNaN(d) ? null : d;
}
function dateFromName(n){
  let m = n.match(/(\d{2})\.(\d{2})\.(\d{4})/); if (m) return new Date(+m[3], +m[2]-1, +m[1]);
  m = n.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return new Date(+m[1], +m[2]-1, +m[3]);
  return null;
}
const dstr = d => d ? d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) : '';
const codes = s => (s == null ? [] : String(s).replace(/[\[\]]/g,'').replace(/ - /g, ',').split(',').map(x => x.trim()).filter(Boolean));
const norm = s => String(s||'').normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z ]/g,' ').replace(/ city\b/g,' ').split(/\s+/).filter(Boolean);

/* ------------------------------------------------------------------ geocoding (offline) */
const geoCache = new Map();
function locate(city, county, zip, country){
  const key = [city,county,zip,country].join('|');
  if (geoCache.has(key)) return geoCache.get(key);
  const cc = REF.cc[country]; let res = null;
  if (cc === 'GB' && zip){
    const m = String(zip).toUpperCase().trim().match(/^([A-Z]{1,2})\d/);
    if (m && REF.uk[m[1]]){ const h = REF.cities[norm(REF.uk[m[1]]).join(' ') + '|GB']; if (h) res = [h[0], h[1], 'postcode']; }
  }
  if (!res && cc){
    const parts = `${city||''},${county||''}`.split(/[,/;-]/).filter(p => p.trim());
    outer: for (const p of parts){
      const t = norm(p);
      for (let L = t.length; L > 0; L--) for (let i = 0; i + L <= t.length; i++){
        const h = REF.cities[t.slice(i, i+L).join(' ') + '|' + cc];
        if (h){ res = [h[0], h[1], 'city']; break outer; }
      }
    }
  }
  if (!res && cc && REF.big[cc]) res = [REF.big[cc][0], REF.big[cc][1], 'country'];
  if (!res) res = [null, null, 'none'];
  geoCache.set(key, res); return res;
}
function km(a1,o1,a2,o2){
  if ([a1,o1,a2,o2].some(v => v == null)) return null;
  const p = Math.PI/180, h = Math.sin((a2-a1)*p/2)**2 + Math.cos(a1*p)*Math.cos(a2*p)*Math.sin((o2-o1)*p/2)**2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/* ------------------------------------------------------------------ categorisation */
const SCHEME_RULES = [
  ['Vehicle body repair', /P02\/03|VEHICLE/],
  ['Construction products', /PCPR|P03\/|P04\/36|P04\/26|CONSTRUCT|CONCRETE|GLASS|WINDOW|STRUCTURAL|PNHSS|HIGHWAY/],
  ['BIM & digital trust', /PBIM|ISO19650|ETSI|DIAT|DIGITAL|ELECTRONIC SI/],
  ['Carbon & sustainability', /FOOTPRINT|2080|CARBON|PCFV|GHG/],
  ['Fire & security', /P06\/23|P06\/20|P04\/01|BAFE|FIRE|EXTINGU|SECUR|ALARM/],
  ['Electrical & electronics', /P06\/|ENEC|ELEC/],
  ['PPE', /P38\/|PPE|PERSONAL PROT|HELMET/],
  ['Gas & pressure', /P04\/04|P04\/09|P04\/33|P04\/34|GAS|PRESSURE/],
  ['Healthcare & antimicrobial', /PAMR|ANTIMICROB|MEDIC|HEALTH/],
  ['Inclusive service', /PINCSER|INCLUSIVE/],
  ['Verification (P110)', /P110/],
  ['Kitemark (general)', /P109|KITEMARK/],
];
const TYPE_MAP = {CAV:'Surveillance', Initial:'Initial certification', 'Re-Assessment':'Re-certification', Pre:'Pre-assessment', Other:'Other visits'};
function schemeOf(p){ const s = String(p||'').toUpperCase(); if (!s) return 'Not specified'; for (const [c, rx] of SCHEME_RULES) if (rx.test(s)) return c; return 'Other schemes'; }

function prepare(raw){
  return raw.map(r => {
    const d = parseDate(r['Op start date']);
    const pfull = (r['P code'] && String(r['P code']).trim()) ? r['P code'] : (r['Contract P Codes'] || r['Contract T/BIAF P & S/A Codes'] || '');
    const tsrc = r['T/BIAF code'] || pfull;
    const at = r['Assignee type'];
    const [lat, lon, gq] = locate(r['City'], r['County'], r['Zip'], r['Country']);
    const pcode = String(r['SMO PC'] ?? '').trim();
    return {
      raw: r, id: String(r['ID'] ?? r['SMO']), key: `${r['ID']}|${r['Start Month']}|${r['Start Year'] ?? ''}`,
      smo: String(r['SMO'] ?? ''), desc: r['SMO desc'] || '', site: r['Site'] ?? '', siteDesc: r['Site desc'] || '', account: r['Account'] ?? '',
      city: r['City'] || '', country: r['Country'] || '', date: d, month: d ? d.getMonth()+1 : 0, year: d ? d.getFullYear() : 0,
      days: +r['Op days in period'] || 0, status: r['Status'] || '', role: r['Role'] || '', atype: at || '',
      assignee: r['Assignee Id'] != null && r['Assignee Id'] !== '' ? String(r['Assignee Id']) : null,
      who: tcase(`${r['Assignee first']||''} ${r['Assignee last']||''}`),
      region: REF.region[r['Country']] || 'Other', pcRegion: REF.pc[pcode] || REF.pc[pcode.slice(0,4)] || 'Other',
      scheme: schemeOf(pfull), type: TYPE_MAP[r['Type']] || 'Other visits',
      mode: r['Completely Remote Audit'] === 'Y' ? 'Remote' : 'On-site',
      resource: at === 'ER' ? 'External (ER)' : (at ? 'Internal' : 'Unassigned'),
      P: new Set(codes(pfull).filter(c => c.startsWith('P'))), T: new Set(codes(tsrc).filter(c => /^T\d/.test(c))),
      reason: r['Unbooked Reason'] || '', cso: r['CSO'] || '', lat, lon, gq,
    };
  });
}

/* ------------------------------------------------------------------ assessor model */
const GENERIC = new Set(['P109 KITEMARK SAFETY MARK']);
function profiles(rows){
  const by = new Map();
  for (const r of rows) if (r.assignee){ if (!by.has(r.assignee)) by.set(r.assignee, []); by.get(r.assignee).push(r); }
  const out = new Map();
  for (const [aid, g] of by){
    const lead = g.filter(r => ['TL','TM','TE','RR','TV'].includes(r.role));
    let pts = g.filter(r => r.mode === 'On-site' && r.lat != null && r.gq !== 'country');
    if (!pts.length) pts = g.filter(r => r.lat != null);
    let base = [null, null];
    if (pts.length){
      const cnt = {}; pts.forEach(r => cnt[r.country] = (cnt[r.country]||0) + 1);
      const top = Object.entries(cnt).sort((a,b) => b[1]-a[1])[0][0];
      const c = pts.filter(r => r.country === top), med = a => { a.sort((x,y)=>x-y); return a[Math.floor(a.length/2)]; };
      base = [med(c.map(r => r.lat)), med(c.map(r => r.lon))];
    }
    const P = {}, T = {};
    lead.forEach(r => { r.P.forEach(x => P[x] = (P[x]||0)+1); r.T.forEach(x => T[x] = (T[x]||0)+1); });
    out.set(aid, {name: g[0].who, type: g[0].atype, base, P, T, sites: new Set(g.map(r => r.site)), accounts: new Set(g.map(r => r.account))});
  }
  return out;
}
function loadByMonth(rows){
  const m = new Map();
  rows.forEach(r => { if (r.assignee && (r.status === 'Booked' || r.status === 'Done')){ const k = r.assignee + '|' + r.year + '|' + r.month; m.set(k, (m.get(k)||0) + r.days); } });
  return m;
}
function suggest(job, prof, load, k = 3){
  let needP = [...job.P].filter(x => !GENERIC.has(x)); if (!needP.length) needP = [...job.P];
  const needT = [...job.T], remote = job.mode === 'Remote', out = [];
  for (const [aid, p] of prof){
    const pHit = needP.reduce((a, x) => a + (p.P[x]||0), 0), tHit = needT.reduce((a, x) => a + (p.T[x]||0), 0);
    const sameSite = job.site !== '' && p.sites.has(job.site), sameAcc = job.account !== '' && p.accounts.has(job.account);
    const ok = needP.length ? pHit > 0 : needT.length ? tHit > 0 : (sameSite || sameAcc);
    if (!ok) continue;
    let d = km(job.lat, job.lon, p.base[0], p.base[1]); if (d == null) d = 5000;
    const ld = load.get(aid + '|' + job.year + '|' + job.month) || 0;
    const score = (remote ? 0 : d) + 60*ld - 400*sameSite - 150*sameAcc - 30*Math.min(pHit + tHit, 10);
    const why = [];
    if (pHit) why.push(`led ${pHit} audit${pHit>1?'s':''} on this scheme`); else if (tHit) why.push(`${tHit} audit${tHit>1?'s':''} on this technical code`);
    if (sameSite) why.push('audited this site before'); else if (sameAcc) why.push('knows this client');
    why.push(remote ? 'remote audit' : `~${Math.round(d).toLocaleString()} km away`);
    why.push(`${fmt(ld)} day${ld===1?'':'s'} booked that month`);
    out.push({score, aid, name: p.name, type: p.type, why: why.join('; ')});
  }
  return out.sort((a,b) => a.score - b.score).slice(0, k);
}
function backtest(rows){
  const done = rows.filter(r => r.status === 'Done' && r.date).map(r => r.date.getTime()).sort((a,b)=>a-b);
  if (done.length < 200) return null;
  const cut = done[Math.floor(done.length/2)];
  const train = rows.filter(r => r.date && r.date.getTime() < cut);
  const seen = new Set(); const test = [];
  rows.forEach(r => { if (r.date && r.date.getTime() >= cut && r.status === 'Done' && r.role === 'TL' && r.assignee && !seen.has(r.smo)){ seen.add(r.smo); test.push(r); } });
  const prof = profiles(train), load = loadByMonth(train);
  let n=0,h1=0,h3=0,h5=0;
  for (const j of test){ if (!prof.has(j.assignee)) continue; n++; const s = suggest(j, prof, load, 5).map(x => x.aid);
    h1 += s.slice(0,1).includes(j.assignee); h3 += s.slice(0,3).includes(j.assignee); h5 += s.includes(j.assignee); }
  return n ? {n, top1: h1/n, top3: h3/n, top5: h5/n, cut: new Date(cut)} : null;
}

/* ------------------------------------------------------------------ reports */
function pctUnbooked(rows){
  const t = {}; PCR.concat(['Other']).forEach(r => t[r] = {Addon:0,Booked:0,Done:0,Unbooked:0});
  rows.forEach(r => { const x = t[r.pcRegion] || (t[r.pcRegion] = {Addon:0,Booked:0,Done:0,Unbooked:0}); if (x[r.status] != null) x[r.status] += r.days; });
  const out = Object.entries(t).filter(([,v]) => v.Addon+v.Booked+v.Done+v.Unbooked > 0).map(([k,v]) => ({region:k, ...v, total: v.Addon+v.Booked+v.Done+v.Unbooked}));
  const tot = out.reduce((a,v) => ({Addon:a.Addon+v.Addon,Booked:a.Booked+v.Booked,Done:a.Done+v.Done,Unbooked:a.Unbooked+v.Unbooked,total:a.total+v.total}), {Addon:0,Booked:0,Done:0,Unbooked:0,total:0});
  out.push({region:'Total', ...tot});
  out.forEach(v => v.pct = v.total ? (v.Unbooked + v.Addon)/v.total : 0);
  return out;
}
function pendingReports(rows, rdate){
  const cutoff = new Date(rdate.getTime() - 6*DAY), seen = new Set(), out = [];
  rows.forEach(r => { if (r.status === 'Booked' && r.role === 'TL' && r.date && r.date < cutoff && !seen.has(r.id)){ seen.add(r.id); out.push({...r, overdue: Math.round((rdate - r.date)/DAY)}); } });
  return out.sort((a,b) => b.overdue - a.overdue);
}

/* ------------------------------------------------------------------ state + UI */
let S = null;
const tip = $('tip');
document.addEventListener('mousemove', e => { const t = e.target.closest && e.target.closest('[data-tip]');
  if (t){ tip.innerHTML = t.dataset.tip; tip.style.opacity = 1; tip.style.left = Math.min(e.clientX+14, innerWidth-290)+'px'; tip.style.top = (e.clientY+14)+'px'; } else tip.style.opacity = 0; });

function readFile(file){
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => { try {
        const wb = XLSX.read(new Uint8Array(fr.result), {type:'array', cellDates:true, dense:true});
        let best = [];
        for (const n of wb.SheetNames){ const rows = XLSX.utils.sheet_to_json(wb.Sheets[n], {defval:null, raw:true});
          if (rows.length && REQUIRED.every(c => c in rows[0])) best = best.concat(rows); }
        if (!best.length){ const first = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {defval:null});
          const miss = REQUIRED.filter(c => !(first[0] && c in first[0]));
          return rej(new Error(`This doesn't look like the workload export - missing column(s): ${miss.join(', ')}`)); }
        res(best);
      } catch(e){ rej(e); } };
    fr.onerror = () => rej(fr.error); fr.readAsArrayBuffer(file);
  });
}
function setStatus(msg, err){ $('status').innerHTML = msg; $('status').className = 'status' + (err ? ' err' : ''); }

const files = {cur: null, prev: null};
function bindDrop(zoneId, inputId, slot){
  const z = $(zoneId), inp = $(inputId);
  z.onclick = () => inp.click();
  inp.onchange = () => { if (inp.files[0]) pick(slot, inp.files[0]); };
  ['dragover','dragenter'].forEach(ev => z.addEventListener(ev, e => { e.preventDefault(); z.classList.add('over'); }));
  ['dragleave','drop'].forEach(ev => z.addEventListener(ev, e => { e.preventDefault(); z.classList.remove('over'); }));
  z.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) pick(slot, f); });
}
function pick(slot, f){
  files[slot] = f; $(slot === 'cur' ? 'curName' : 'prevName').textContent = f.name;
  $(slot === 'cur' ? 'dzCur' : 'dzPrev').classList.add('has');
  if (slot === 'cur'){ const d = dateFromName(f.name) || new Date(); $('rdate').value = d.toISOString().slice(0,10); }
  $('go').disabled = !files.cur;
}
bindDrop('dzCur','fCur','cur'); bindDrop('dzPrev','fPrev','prev');

$('go').onclick = async () => {
  $('go').disabled = true;
  try {
    setStatus('<span class="spin"></span> Reading this week’s file… (large exports take 5–15 seconds)');
    await new Promise(r => setTimeout(r, 30));
    const cur = prepare(await readFile(files.cur));
    let prev = null;
    if (files.prev){ setStatus('<span class="spin"></span> Reading last week’s file…'); await new Promise(r => setTimeout(r, 30)); prev = prepare(await readFile(files.prev)); }
    setStatus('<span class="spin"></span> Building the overview and matching assessors…'); await new Promise(r => setTimeout(r, 30));
    const rdate = parseDate($('rdate').value) || new Date();
    const pdate = files.prev ? (dateFromName(files.prev.name) || new Date(rdate - 7*DAY)) : null;
    S = build(cur, prev, rdate, pdate);
    setStatus(`✓ Processed <b>${cur.length.toLocaleString()}</b> rows from <b>${esc(files.cur.name)}</b>${prev ? ` and compared with <b>${esc(files.prev.name)}</b>` : ''}. Nothing left your computer.`);
    $('upload').classList.add('compact'); $('results').classList.remove('hide');
    renderAll();
  } catch(e){ console.error(e); setStatus('⚠ ' + esc(e.message || e), true); }
  $('go').disabled = false;
};

function build(cur, prev, rdate, pdate){
  const R = {cur, prev, rdate, pdate};
  const years = [...new Set(cur.map(r => r.year).filter(Boolean))].sort();
  R.years = years;
  R.pct = {}; years.forEach(y => R.pct[y] = pctUnbooked(cur.filter(r => r.year === y)));
  if (prev){ R.pctPrev = {}; years.forEach(y => R.pctPrev[y] = pctUnbooked(prev.filter(r => r.year === y)));
    const pu = new Set(prev.filter(r => r.status === 'Unbooked').map(r => r.key)), cu = new Set(cur.filter(r => r.status === 'Unbooked').map(r => r.key));
    const now = new Map(cur.map(r => [r.key, r.status]));
    R.newUnb = cur.filter(r => r.status === 'Unbooked' && !pu.has(r.key));
    R.rebooked = prev.filter(r => r.status === 'Unbooked' && !cu.has(r.key) && now.get(r.key) === 'Booked');
    R.pendingPrev = pendingReports(prev, pdate);
    // reports uploaded during the week: TL Booked last week -> Done now
    const mid = new Date((pdate.getTime() + rdate.getTime())/2), seen = new Set();
    R.closed = prev.filter(r => r.status === 'Booked' && r.role === 'TL' && r.date && r.date <= rdate && now.get(r.key) === 'Done' && !seen.has(r.id) && seen.add(r.id))
      .map(r => ({...r, upload: Math.max(0, Math.floor((mid - r.date)/DAY))}));
  }
  R.pending = pendingReports(cur, rdate);
  R.unbooked = cur.filter(r => r.status === 'Unbooked').sort((a,b) => (a.date||0) - (b.date||0));
  const hist = cur.filter(r => r.assignee);
  R.prof = profiles(hist); R.load = loadByMonth(cur);
  R.sugg = R.unbooked.filter((r, i, a) => a.findIndex(x => x.key === r.key) === i).map(j => ({job: j, c: suggest(j, R.prof, R.load, 3)}));
  R.bt = backtest(cur);
  return R;
}

/* ------------------------------------------------------------------ charts */
function hbars(items, unit = 'days', W = 560){
  const rh = 30, lab = 190, vw = 70, mx = Math.max(...items.map(i => i[1]), 1);
  let s = `<svg viewBox="0 0 ${W} ${items.length*rh+6}" width="100%">`;
  items.forEach(([n, v, extra], i) => { const y = 3 + i*rh, w = Math.max(2, (W-lab-vw)*v/mx);
    s += `<g data-tip="${esc(n)}: ${fmt(v)} ${unit}${extra ? ' · ' + esc(extra) : ''}"><rect x="0" y="${y}" width="${W}" height="${rh}" fill="transparent"/>
    <text x="${lab-10}" y="${y+19}" text-anchor="end" class="lbl">${esc(n.length > 26 ? n.slice(0,25)+'…' : n)}</text>
    <rect x="${lab}" y="${y+7}" width="${w}" height="16" rx="4" fill="var(--s1)"/><text x="${lab+w+7}" y="${y+19}" class="val">${typeof v === 'number' && unit === '%' ? (v).toFixed(1)+'%' : fmt(v)}</text></g>`; });
  return s + '</svg>';
}
function stacked(ms, series, keys, colors){
  const W = 560, H = 230, mx = Math.max(...series.map(a => a.reduce((p,q)=>p+q,0)), 1), bw = (W-10)/ms.length;
  let s = `<svg viewBox="0 0 ${W} ${H+24}" width="100%"><line x1="0" x2="${W}" y1="${H}" y2="${H}" class="axis"/>`;
  ms.forEach((m, i) => { let y = H; const x = 5 + i*bw + bw*.18, w = bw*.64, t = series[i].reduce((p,q)=>p+q,0);
    const segs = series[i].map((v,k) => [v,k]).filter(([v]) => v > 0);
    segs.forEach(([v,k], j) => { const h = (H-22)*v/mx, top = j === segs.length-1;
      s += `<g data-tip="${esc(m)} · ${keys[k]}: ${fmt(v)}"><rect x="${x}" y="${y-h+(j?1:0)}" width="${w}" height="${Math.max(0,h-(j?1:0))}" rx="${top?4:0}" fill="${colors[k]}"/></g>`; y -= h; });
    s += `<text x="${x+w/2}" y="${y-5}" text-anchor="middle" class="val">${t ? fmt(t) : ''}</text><text x="${x+w/2}" y="${H+17}" text-anchor="middle" class="lbl">${esc(m)}</text>`; });
  return s + '</svg>';
}
const legend = (keys, colors) => `<div class="legend">${keys.map((k,i) => `<span><i style="background:${colors[i]}"></i>${k}</span>`).join('')}</div>`;
const tile = (a, b, c, cls='') => `<div class="tile"><div class="tl">${a}</div><div class="tv ${cls}">${b}</div><div class="ts">${c}</div></div>`;
const pct = v => (v*100).toFixed(1) + '%';
function table(cols, rows){ return `<div class="scroll"><table><thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${
  rows.map(r => `<tr>${cols.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${cols.length}" class="why">Nothing to show</td></tr>`}</tbody></table></div>`; }
function delta(a, b, isPct){ if (b == null) return ''; const d = a - b; if (Math.abs(d) < 1e-9) return 'no change vs last week';
  return `<span class="${d < 0 ? 'good' : 'bad'}">${d > 0 ? '▲' : '▼'} ${isPct ? (Math.abs(d)*100).toFixed(1)+' pts' : Math.abs(d)}</span> vs last week`; }

/* ------------------------------------------------------------------ tabs */
document.querySelectorAll('.tab').forEach(b => b.onclick = () => { document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('hide', p.id !== b.dataset.t)); });

function renderAll(){ renderOverview(); renderUnbooked(); renderPending(); renderAssign(); }

function opts(el, arr, all){ const v = el.value; el.innerHTML = (all ? `<option value="">${all}</option>` : '') + arr.map(x => `<option>${esc(x)}</option>`).join(''); if ([...el.options].some(o => o.value === v)) el.value = v; }
function renderOverview(){
  const rows0 = S.cur, uniq = k => [...new Set(rows0.map(r => r[k]))].filter(Boolean).sort();
  opts($('fr'), uniq('region'), 'All regions'); opts($('fs'), ST, 'All statuses'); opts($('fc'), uniq('scheme'), 'All schemes');
  opts($('fy'), S.years.map(String), S.years.length > 1 ? 'All years' : null);
  ['fr','fs','fc','fy'].forEach(i => $(i).onchange = drawOverview); drawOverview();
}
function drawOverview(){
  const r = $('fr').value, st = $('fs').value, sc = $('fc').value, y = +$('fy').value || 0;
  const rows = S.cur.filter(x => (!r || x.region === r) && (!st || x.status === st) && (!sc || x.scheme === sc) && (!y || x.year === y));
  const sum = f => rows.filter(f).reduce((a,b) => a + b.days, 0), tot = sum(() => true), p = v => tot ? Math.round(v/tot*100) + '%' : '–';
  $('tiles').innerHTML = tile('Audit days', fmt(tot), `${rows.length.toLocaleString()} job lines`) + tile('Done', p(sum(x => x.status==='Done')), fmt(sum(x => x.status==='Done'))+' days')
    + tile('Booked', p(sum(x => x.status==='Booked')), fmt(sum(x => x.status==='Booked'))+' days') + tile('Unbooked', fmt(sum(x => x.status==='Unbooked'))+' days', p(sum(x => x.status==='Unbooked'))+' of total')
    + tile('Remote audits', p(sum(x => x.mode==='Remote')), 'of audit days') + tile('External assessors', p(sum(x => x.resource==='External (ER)')), 'of audit days');
  const yrs = y ? [y] : S.years, ms = [], keys = [];
  yrs.forEach(yy => { for (let m = 1; m <= 12; m++) if (rows.some(x => x.year === yy && x.month === m)) { ms.push(yrs.length > 1 ? `${M[m-1]} ${String(yy).slice(2)}` : M[m-1]); keys.push([yy,m]); } });
  const series = keys.map(([yy,m]) => ST.map(s => rows.filter(x => x.year === yy && x.month === m && x.status === s).reduce((a,b) => a + b.days, 0)));
  $('c_month').innerHTML = legend(ST, ST.map(s => SC[s])) + (ms.length ? stacked(ms, series, ST, ST.map(s => SC[s])) : '<p class="why">No data</p>');
  const group = k => { const o = {}; rows.forEach(x => { o[x[k]] = o[x[k]] || [0,0]; o[x[k]][0] += x.days; o[x[k]][1]++; }); return Object.entries(o).sort((a,b) => b[1][0]-a[1][0]).map(([n,[d,c]]) => [n, d, c.toLocaleString()+' job lines']); };
  $('c_region').innerHTML = hbars(group('region')); $('c_scheme').innerHTML = hbars(group('scheme')); $('c_type').innerHTML = hbars(group('type'));
  const split = (k, a, b) => { const va = sum(x => x[k] === a), vb = sum(x => x[k] === b), t = va + vb || 1;
    return `<div class="splitlbl"><span>${a} ${Math.round(va/t*100)}%</span><span>${b} ${Math.round(vb/t*100)}%</span></div>
    <svg viewBox="0 0 560 16" width="100%" style="margin-bottom:10px"><g data-tip="${a}: ${fmt(va)} days"><rect x="0" y="0" width="${Math.max(0,560*va/t-1)}" height="16" rx="4" fill="var(--s1)"/></g>
    <g data-tip="${b}: ${fmt(vb)} days"><rect x="${560*va/t+1}" y="0" width="${Math.max(0,560*vb/t-1)}" height="16" rx="4" fill="var(--s3)"/></g></svg>`; };
  $('c_split').innerHTML = split('mode','On-site','Remote') + split('resource','Internal','External (ER)');
  const ao = {}; rows.filter(x => x.assignee && (x.status === 'Done' || x.status === 'Booked')).forEach(x => ao[x.who] = (ao[x.who]||0) + x.days);
  $('c_ass').innerHTML = hbars(Object.entries(ao).sort((a,b) => b[1]-a[1]).slice(0,12), 'days', 1150);
}

function renderUnbooked(){
  const y0 = S.years.includes(S.rdate.getFullYear()) ? S.rdate.getFullYear() : S.years[0];
  const P = S.pct[y0], Pp = S.pctPrev && S.pctPrev[y0], tot = P.find(x => x.region === 'Total'), totp = Pp && Pp.find(x => x.region === 'Total');
  const near = S.unbooked.filter(r => r.date && r.date >= S.rdate && r.date < new Date(S.rdate.getTime() + 90*DAY));
  const noReason = S.unbooked.filter(r => r.year === y0 && !r.reason).length;
  $('uTiles').innerHTML = tile(`% unbooked days (${y0})`, pct(tot.pct), delta(tot.pct, totp && totp.pct, true) || '(Unbooked + Addon) ÷ all days')
    + tile('Unbooked in next 90 days', near.length, `${fmt(near.reduce((a,b)=>a+b.days,0))} audit days`)
    + tile('Newly unbooked this week', S.newUnb ? S.newUnb.length : '–', S.newUnb ? `${S.rebooked.length} re-booked since last week` : 'add last week’s file to compare')
    + tile(`${y0} unbooked with no reason`, noReason, 'should be filled in by the owner');
  $('uPct').innerHTML = S.years.map(y => `<h3>${y}</h3>` + table([['Profit centre', r => r.region === 'Total' ? `<b>Total</b>` : esc(r.region)], ['Addon', r => fmt(r.Addon)], ['Booked', r => fmt(r.Booked)], ['Done', r => fmt(r.Done)], ['Unbooked', r => fmt(r.Unbooked)], ['Total days', r => fmt(r.total)],
    ['% unbooked', r => `<b>${pct(r.pct)}</b>`], ...(S.pctPrev ? [['Last week', r => { const q = S.pctPrev[y] && S.pctPrev[y].find(x => x.region === r.region); return q ? pct(q.pct) : '–'; }]] : [])], S.pct[y])).join('');
  $('uChart').innerHTML = hbars(P.filter(x => x.region !== 'Total').map(x => [x.region, x.pct*100, `${fmt(x.Unbooked + x.Addon)} of ${fmt(x.total)} days`]), '%');
  const cols = [['Audit date', r => dstr(r.date)], ['Profit centre', r => esc(r.pcRegion)], ['Job', r => `${esc(r.desc)}<div class="why">SMO ${esc(r.smo)} · ${esc(r.siteDesc)}</div>`], ['Location', r => `${esc(r.city)}<div class="why">${esc(r.country)}</div>`], ['Days', r => fmt(r.days)], ['Reason', r => r.reason ? esc(r.reason) : '<span class="flag">missing</span>']];
  $('uNear').innerHTML = table(cols, near);
  $('uNewWrap').classList.toggle('hide', !S.newUnb);
  if (S.newUnb) $('uNew').innerHTML = table(cols, S.newUnb);
}

function pendMatrix(list){
  const regs = PCR.filter(r => list.some(x => x.pcRegion === r)), months = [...new Set(list.map(x => x.year*100 + x.month))].sort();
  const rows = months.map(k => { const o = {m: `${M[k%100-1]} ${Math.floor(k/100)}`}; regs.forEach(r => o[r] = list.filter(x => x.year*100+x.month === k && x.pcRegion === r).length); o.t = regs.reduce((a,r) => a + o[r], 0); return o; });
  const tot = {m: '<b>Total</b>'}; regs.forEach(r => tot[r] = rows.reduce((a,o) => a + o[r], 0)); tot.t = rows.reduce((a,o) => a + o.t, 0); rows.push(tot);
  return table([['Audit month', o => o.m], ...regs.map(r => [r, o => o[r] || '']), ['Total', o => `<b>${o.t}</b>`]], rows);
}
function renderPending(){
  const p = S.pending, int = p.filter(r => r.atype !== 'ER'), ext = p.filter(r => r.atype === 'ER');
  const closed = S.closed || [], avg = closed.length ? closed.reduce((a,b) => a + b.upload, 0)/closed.length : null;
  $('pTiles').innerHTML = tile('Pending reports', p.length, S.pendingPrev ? delta(p.length, S.pendingPrev.length) : 'TL jobs still Booked 7+ days after the audit')
    + tile('Internal / external', `${int.length} / ${ext.length}`, 'internal staff vs ER') + tile('Older than 30 days', p.filter(r => r.overdue > 30).length, 'need chasing')
    + tile('Avg days audit → report', avg == null ? '–' : avg.toFixed(1), avg == null ? 'add last week’s file to estimate' : `est. from ${closed.length} reports uploaded this week`);
  $('pAll').innerHTML = pendMatrix(p); $('pInt').innerHTML = pendMatrix(int); $('pExt').innerHTML = pendMatrix(ext);
  const byReg = PCR.map(r => [r, p.filter(x => x.pcRegion === r).length]).filter(x => x[1]);
  $('pChart').innerHTML = hbars(byReg, 'reports');
  $('pUpWrap').classList.toggle('hide', !closed.length);
  if (closed.length){ const o = {}; closed.forEach(r => { o[r.pcRegion] = o[r.pcRegion] || []; o[r.pcRegion].push(r.upload); });
    $('pUp').innerHTML = hbars(Object.entries(o).map(([k, v]) => [k, v.reduce((a,b)=>a+b,0)/v.length, `${v.length} reports`]), 'days'); }
  $('pList').innerHTML = table([['Days since audit', r => `<b>${r.overdue}</b>`], ['Audit date', r => dstr(r.date)], ['Profit centre', r => esc(r.pcRegion)], ['Job', r => `${esc(r.desc)}<div class="why">SMO ${esc(r.smo)} · ${esc(r.siteDesc)}</div>`], ['Country', r => esc(r.country)], ['Team leader', r => `${esc(r.who)}<div class="why">${r.atype === 'ER' ? 'External' : 'Internal'}</div>`]], p);
}

function renderAssign(){
  const b = S.bt;
  $('aTiles').innerHTML = tile('Unbooked jobs', S.sugg.length, 'with suggestions below') + tile('Assessors learnt', S.prof.size, 'from jobs already in the file')
    + (b ? tile('Real assessor = our #1 pick', Math.round(b.top1*100)+'%', `tested on ${b.n.toLocaleString()} past jobs`) + tile('Real assessor in our top 3', Math.round(b.top3*100)+'%', `${Math.round(b.top5*100)}% in top 5`) : tile('Accuracy check', '–', 'needs more finished jobs in the file'));
  opts($('ar'), [...new Set(S.sugg.map(s => s.job.region))].sort(), 'All regions');
  $('ar').onchange = drawAssign; drawAssign();
}
function drawAssign(){
  const r = $('ar').value;
  $('aTable').innerHTML = table([['Audit date', s => `${dstr(s.job.date)}<div class="why">${fmt(s.job.days)} day(s)</div>`],
    ['Job', s => `${esc(s.job.desc)}<div class="why">SMO ${esc(s.job.smo)} · ${esc(s.job.siteDesc)}</div>`],
    ['Location', s => `${esc(s.job.city)}<div class="why">${esc(s.job.country)} · ${s.job.mode}</div>`], ['Scheme', s => esc(s.job.scheme)],
    ['Suggested assessors', s => s.c.length ? s.c.map((c, i) => `<div class="cand"><b>${i+1}. ${esc(c.name)}</b>${c.type === 'ER' ? ' <span class="why">(external)</span>' : ''}<div class="why">${esc(c.why)}</div></div>`).join('') : '<span class="why">No assessor with this scheme in the file – needs a manual check</span>']],
    S.sugg.filter(s => !r || s.job.region === r));
}

/* ------------------------------------------------------------------ Excel download */
$('dl').onclick = () => {
  const wb = XLSX.utils.book_new(), add = (name, rows) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{Note:'Nothing to show'}]), name);
  const d = r => r.date ? new Date(Date.UTC(r.date.getFullYear(), r.date.getMonth(), r.date.getDate())) : null;
  S.years.forEach(y => add(`% Unbooked ${y}`, S.pct[y].map(r => ({'Profit centre': r.region, Addon: r.Addon, Booked: r.Booked, Done: r.Done, Unbooked: r.Unbooked, 'Total days': r.total, '% unbooked': +(r.pct*100).toFixed(2)}))));
  add('Unbooked list', S.unbooked.map(r => ({'Audit date': d(r), 'Profit centre': r.pcRegion, 'Delivery region': r.region, SMO: r.smo, 'SMO desc': r.desc, Site: r.siteDesc, City: r.city, Country: r.country, Days: r.days, Scheme: r.scheme, 'Unbooked reason': r.reason, CSO: r.cso})));
  if (S.newUnb) add('Newly unbooked', S.newUnb.map(r => ({'Audit date': d(r), 'Profit centre': r.pcRegion, SMO: r.smo, 'SMO desc': r.desc, Site: r.siteDesc, Country: r.country, Days: r.days})));
  add('Pending reports', S.pending.map(r => ({'Days since audit': r.overdue, 'Audit date': d(r), 'Profit centre': r.pcRegion, SMO: r.smo, 'SMO desc': r.desc, Site: r.siteDesc, Country: r.country, 'Team leader': r.who, Resource: r.atype === 'ER' ? 'External' : 'Internal'})));
  add('Suggested assessors', S.sugg.map(s => { const o = {'Audit date': d(s.job), SMO: s.job.smo, 'SMO desc': s.job.desc, Site: s.job.siteDesc, City: s.job.city, Country: s.job.country, Scheme: s.job.scheme, Mode: s.job.mode};
    for (let i = 0; i < 3; i++){ o[`Suggestion ${i+1}`] = s.c[i] ? s.c[i].name : ''; o[`Why ${i+1}`] = s.c[i] ? s.c[i].why : ''; } return o; }));
  const cat = {}; S.cur.forEach(r => { const k = [r.year, r.month, r.region, r.pcRegion, r.status, r.scheme, r.type, r.mode, r.resource].join('|'); cat[k] = (cat[k]||0) + r.days; });
  add('Workload by category', Object.entries(cat).map(([k, v]) => { const [y,m,rg,pc,st,sc,t,mo,rs] = k.split('|'); return {Year:+y, Month:M[m-1]||'', 'Delivery region':rg, 'Profit centre':pc, Status:st, Scheme:sc, 'Audit type':t, Mode:mo, Resource:rs, Days:v}; }));
  XLSX.writeFile(wb, `BSI_Workload_Report_${S.rdate.toISOString().slice(0,10)}.xlsx`);
};
$('again').onclick = () => { $('upload').classList.remove('compact'); window.scrollTo(0,0); };
