'use strict';
// HA TV Smart Sources — server-side resolver adapters.
// Use only with media and provider services you are authorized to access.
const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36';
const timeout = (ms = 10000) => AbortSignal.timeout(ms);
async function getJson(url, headers = {}, ms = 10000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', ...headers }, signal: timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function getText(url, headers = {}, ms = 10000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*', ...headers }, signal: timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}

async function vixsrc(tmdbId, kind, season, episode) {
  const base = 'https://vixsrc.to';
  const api = kind === 'series' ? `${base}/api/tv/${tmdbId}/${season}/${episode}` : `${base}/api/movie/${tmdbId}`;
  const meta = await getJson(api, { Referer: base, Origin: base }, 10000);
  if (!meta || typeof meta.src !== 'string' || !meta.src.startsWith('/')) return [];
  const html = await getText(base + meta.src, { Referer: base, Origin: base }, 10000);
  const token = html.match(/token["']\s*:\s*["']([^"']+)/)?.[1];
  const expires = html.match(/expires["']\s*:\s*["']([^"']+)/)?.[1];
  const playlist = html.match(/url\s*:\s*["']([^"']+)/)?.[1];
  if (!token || !expires || !playlist || Number(expires) * 1000 < Date.now() + 30000) return [];
  const playlistUrl = new URL(playlist, base).toString();
  if (!playlistUrl.startsWith('https://')) return [];
  const master = playlistUrl + (playlistUrl.includes('?') ? '&' : '?') + `token=${encodeURIComponent(token)}&expires=${encodeURIComponent(expires)}&h=1`;
  const manifest = await getText(master, { Referer: api, Origin: base }, 10000);
  const heights = [...manifest.matchAll(/RESOLUTION=\d+x(\d+)/g)].map(x => Number(x[1])).filter(Number.isFinite);
  if (!heights.length) return [];
  const quality = Math.max(...heights);
  return [{ provider: 'VixSrc', label: `VixSrc • ${quality}p`, quality: `${quality}p`, url: master, headers: { Referer: api, Origin: base, 'User-Agent': UA } }];
}

async function vidlink(tmdbId, kind, season, episode) {
  const enc = await getJson('https://enc-dec.app/api/enc-vidlink?text=' + encodeURIComponent(String(tmdbId)), {}, 8000);
  const code = enc && enc.result;
  if (!code) return [];
  const base = 'https://vidlink.pro';
  const url = kind === 'series'
    ? `${base}/api/b/tv/${encodeURIComponent(code)}/${season}/${episode}?multiLang=0`
    : `${base}/api/b/movie/${encodeURIComponent(code)}?multiLang=0`;
  const data = await getJson(url, { Referer: base, Origin: base }, 10000);
  const qualities = data && data.stream && data.stream.qualities;
  if (!qualities || typeof qualities !== 'object') return [];
  const rank = q => String(q).toLowerCase() === '4k' ? 2160 : (parseInt(q, 10) || 0);
  return Object.entries(qualities).filter(([, x]) => x && typeof x.url === 'string' && /^https:\/\//i.test(x.url))
    .sort((a, b) => rank(b[0]) - rank(a[0])).map(([q, x]) => ({ provider: 'Vidlink', label: `Vidlink • ${q}`, quality: q, url: x.url, headers: { Referer: base, 'User-Agent': UA } }));
}

module.exports = function registerSmartSources(app, { logAction }) {
  const configPath = process.env.HA_TV_SOURCES_CONFIG_PATH || path.join(__dirname, 'data', 'stream-sources.json');
  const defaults = { providers: [
    { id: 'vixsrc', name: 'VixSrc', enabled: true, priority: 1 },
    { id: 'vidlink', name: 'Vidlink', enabled: true, priority: 2 }
  ] };
  let config = defaults;
  try {
    const saved = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    if (saved && Array.isArray(saved.providers)) config = saved;
  } catch (_) {}
  const providerFns = { vixsrc, vidlink };
  const attempts = new Map();
  const rateAllowed = key => {
    const now = Date.now(), old = attempts.get(key) || { at: now, n: 0 };
    if (now - old.at > 60000) { old.at = now; old.n = 0; }
    old.n++; attempts.set(key, old);
    return old.n <= 12;
  };

  app.get(['/vod/streams', '/api/vod/streams'], async (req, res) => {
    const tmdbId = Number(req.query.tmdb_id);
    const kind = req.query.kind === 'series' ? 'series' : 'movie';
    const season = Number(req.query.season), episode = Number(req.query.episode);
    if (!Number.isSafeInteger(tmdbId) || tmdbId <= 0) return res.status(400).json({ success: false, message: 'tmdb_id غير صالح' });
    if (kind === 'series' && (!Number.isInteger(season) || season < 0 || !Number.isInteger(episode) || episode < 1))
      return res.status(400).json({ success: false, message: 'رقم الموسم والحلقة مطلوبان للمسلسل' });
    const key = req.device && (req.device.did || req.device.cid) || req.ip;
    if (!rateAllowed(String(key))) return res.status(429).json({ success: false, message: 'تجاوزت عدد محاولات البحث عن المصادر، حاول لاحقاً' });
    const enabled = [...config.providers].filter(p => p.enabled && providerFns[p.id]).sort((a, b) => a.priority - b.priority);
    const results = await Promise.all(enabled.map(async p => {
      try { return await providerFns[p.id](tmdbId, kind, season, episode); }
      catch (e) { console.warn('[HA TV source]', p.id, e.message); return []; }
    }));
    const seen = new Set(), sources = [];
    results.flat().forEach(s => {
      if (!s || !s.url || seen.has(s.url)) return;
      seen.add(s.url); sources.push(s);
    });
    res.json({ success: true, tmdb_id: tmdbId, kind, providers_checked: enabled.map(p => p.id), sources });
  });

  app.get(['/admin/stream-sources', '/api/admin/stream-sources'], (req, res) => res.json({ success: true, data: config }));
  app.put(['/admin/stream-sources', '/api/admin/stream-sources'], async (req, res) => {
    try {
      const incoming = Array.isArray(req.body && req.body.providers) ? req.body.providers : [];
      const allowed = new Set(Object.keys(providerFns));
      const providers = incoming.filter(p => p && allowed.has(p.id)).map((p, i) => ({
        id: p.id, name: p.id === 'vixsrc' ? 'VixSrc' : 'Vidlink', enabled: p.enabled === true,
        priority: Math.max(1, Math.min(20, Number(p.priority) || i + 1))
      }));
      if (!providers.length) return res.status(400).json({ success: false, message: 'يجب اختيار مصدر واحد على الأقل' });
      config = { providers };
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
      if (logAction) await logAction(req.user && req.user.name, 'إعداد مصادر التشغيل', providers.map(p => `${p.name}:${p.enabled ? 'ON' : 'OFF'}#${p.priority}`).join('، '));
      res.json({ success: true, data: config, persistence: 'local-file' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
  });
};
