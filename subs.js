// subs.js — الترجمة من عدة مصادر: OpenSubtitles وSubDL وWyzie (كلها اختيارية؛ يعمل ما أُعدّت مفاتيحه).
//   GET /subs/search?id=<معرّف الفيلم/المسلسل>&season=&episode=&lang=ar,en
//   GET /subs/file?p=<المصدر>&ref=<مرجع الملف>&lang=ar    → { success, srt: "نص SRT موحّد UTF-8" }
//
// متغيرات Render (أضف ما تملكه فقط):
//   OPENSUBTITLES_API_KEY  + OPENSUBTITLES_USER + OPENSUBTITLES_PASS   (التنزيل يحتاج حساباً)
//   SUBDL_API_KEY
//   WYZIE_API_KEY          (اختياري؛ بعض الإصدارات تعمل بلا مفتاح)
// المفاتيح تبقى في السيرفر ولا تصل إلى التطبيق أبداً.
const zlib = require('zlib');

const UA = 'HA-TV v1.0';
const MAX_BYTES = 3 * 1024 * 1024;
const LANG_NAMES = { arabic: 'ar', english: 'en', french: 'fr', spanish: 'es', turkish: 'tr', german: 'de', italian: 'it', russian: 'ru', portuguese: 'pt', persian: 'fa', hindi: 'hi', kurdish: 'ku', indonesian: 'id' };

const normLang = (v) => {
    const s = String(v || '').trim().toLowerCase();
    if (!s) return '';
    if (LANG_NAMES[s]) return LANG_NAMES[s];
    return s.slice(0, 2);
};

// ---------- فك الضغط والترميز والتحويل إلى SRT (دوال نقية وقابلة للاختبار) ----------
function unzipFirstSubtitle(buf) {
    let e = buf.length - 22;
    while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
    if (e < 0) throw new Error('ملف ZIP غير صالح');
    const count = buf.readUInt16LE(e + 10);
    let p = buf.readUInt32LE(e + 16);
    const entries = [];
    for (let i = 0; i < count; i++) {
        if (buf.readUInt32LE(p) !== 0x02014b50) break;
        const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
        const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
        const off = buf.readUInt32LE(p + 42);
        entries.push({ name: buf.toString('utf8', p + 46, p + 46 + nlen), method, csize, off });
        p += 46 + nlen + xlen + clen;
    }
    const pick = entries.find(x => /\.srt$/i.test(x.name)) || entries.find(x => /\.(vtt)$/i.test(x.name));
    if (!pick) throw new Error('لا يوجد ملف ترجمة (srt/vtt) داخل الأرشيف');
    const nlen = buf.readUInt16LE(pick.off + 26), xlen = buf.readUInt16LE(pick.off + 28);
    const start = pick.off + 30 + nlen + xlen;
    const raw = buf.subarray(start, start + pick.csize);
    if (pick.method === 0) return raw;
    if (pick.method === 8) return zlib.inflateRawSync(raw);
    throw new Error('طريقة ضغط غير مدعومة');
}

function decodeText(buf, lang) {
    if (buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF) buf = buf.subarray(3);
    if (buf[0] === 0xFF && buf[1] === 0xFE) return new TextDecoder('utf-16le').decode(buf.subarray(2));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { /* ليس UTF-8 */ }
    const enc = lang === 'ar' ? 'windows-1256' : lang === 'ru' ? 'windows-1251' : lang === 'tr' ? 'windows-1254' : 'windows-1252';
    try { return new TextDecoder(enc).decode(buf); } catch (e) { return buf.toString('latin1'); }
}

function toSrt(text) {
    let t = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (/^\[Script Info\]/i.test(t)) throw new Error('صيغة ASS غير مدعومة');
    if (/^WEBVTT/.test(t)) {
        const blocks = t.split(/\n{2,}/).slice(1).filter(b => !/^(NOTE|STYLE|REGION)\b/.test(b.trim()));
        let n = 0;
        t = blocks.map(b => {
            const lines = b.split('\n');
            const ti = lines.findIndex(l => l.includes('-->'));
            if (ti < 0) return null;
            const time = lines[ti].replace(/(\d{1,2}:)?(\d{2}):(\d{2})\.(\d{3})/g, (m, h, mi, s, ms) => (h ? h.padStart(3, '0') : '00:') + mi + ':' + s + ',' + ms)
                .replace(/(-->\s*\S+).*/, '$1');
            return (++n) + '\n' + time + '\n' + lines.slice(ti + 1).join('\n');
        }).filter(Boolean).join('\n\n');
    }
    t = t.replace(/<\/?(?:i|b|u|font|c|v)[^>]*>/gi, '').replace(/\{\\[^}]*\}/g, '');
    if (!/\d\d:\d\d:\d\d,\d{3}\s*-->/.test(t)) throw new Error('الملف ليس ترجمة SRT صالحة');
    return t + '\n';
}

module.exports = function registerSubs(app, { supabase }) {
    const OS_KEY = process.env.OPENSUBTITLES_API_KEY || '';
    const OS_USER = process.env.OPENSUBTITLES_USER || '';
    const OS_PASS = process.env.OPENSUBTITLES_PASS || '';
    const SUBDL_KEY = process.env.SUBDL_API_KEY || '';
    const WYZIE_KEY = process.env.WYZIE_API_KEY || '';

    const getJson = async (url, opts = {}, ms = 9000) => {
        const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(ms) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
    };
    const getBytes = async (url, opts = {}) => {
        const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const b = Buffer.from(await r.arrayBuffer());
        if (b.length > MAX_BYTES) throw new Error('الملف كبير جداً');
        return b;
    };

    // ----------------------------------------------------------- البحث
    async function searchOpenSubtitles(q) {
        const p = new URLSearchParams({ languages: q.langs.join(','), order_by: 'download_count', order_direction: 'desc' });
        if (q.episode) { p.set('parent_tmdb_id', q.tmdb); p.set('season_number', q.season); p.set('episode_number', q.episode); }
        else p.set('tmdb_id', q.tmdb);
        const j = await getJson('https://api.opensubtitles.com/api/v1/subtitles?' + p, { headers: { 'Api-Key': OS_KEY, 'User-Agent': UA, Accept: 'application/json' } });
        return (j.data || []).map(d => {
            const a = d.attributes || {}, f = (a.files || [])[0] || {};
            return f.file_id ? { provider: 'opensubtitles', lang: normLang(a.language), label: a.release || f.file_name || '', ref: String(f.file_id), downloads: a.download_count || 0 } : null;
        }).filter(Boolean);
    }

    async function searchSubdl(q) {
        const p = new URLSearchParams({ api_key: SUBDL_KEY, tmdb_id: q.tmdb, type: q.episode ? 'tv' : 'movie', languages: q.langs.map(l => l.toUpperCase()).join(','), subs_per_page: '30' });
        if (q.episode) { p.set('season_number', q.season); p.set('episode_number', q.episode); }
        const j = await getJson('https://api.subdl.com/api/v1/subtitles?' + p);
        return (j.subtitles || []).map(s => (s.url && /^\/subtitle\/[\w.\-]+\.zip$/.test(s.url))
            ? { provider: 'subdl', lang: normLang(s.language || s.lang), label: s.release_name || s.name || '', ref: s.url, downloads: 0 } : null).filter(Boolean);
    }

    async function searchWyzie(q) {
        const out = [];
        for (const lang of q.langs) {
            const p = new URLSearchParams({ id: q.tmdb, language: lang, format: 'srt' });
            if (q.episode) { p.set('season', q.season); p.set('episode', q.episode); }
            if (WYZIE_KEY) p.set('key', WYZIE_KEY);
            const j = await getJson('https://sub.wyzie.ru/search?' + p);
            (Array.isArray(j) ? j : []).slice(0, 15).forEach(s => {
                if (s && s.url) out.push({ provider: 'wyzie', lang: normLang(s.language || lang), label: s.release || s.display || s.source || '', ref: s.url, downloads: 0 });
            });
        }
        return out;
    }

    const PROVIDERS = [
        { name: 'opensubtitles', enabled: () => !!OS_KEY, run: searchOpenSubtitles },
        { name: 'subdl', enabled: () => !!SUBDL_KEY, run: searchSubdl },
        { name: 'wyzie', enabled: () => true, run: searchWyzie },
    ];

    app.get(['/subs/search', '/api/subs/search'], async (req, res) => {
        try {
            const id = parseInt(req.query.id, 10);
            if (!id) return res.status(400).json({ success: false, message: 'معرّف غير صالح' });
            const { data: row, error } = await supabase.from('channels').select('id, kind, tmdb_id').eq('id', id).maybeSingle();
            if (error) throw new Error(error.message);
            if (!row || !(row.tmdb_id > 0)) return res.json({ success: true, items: [], providers: [], note: 'العنصر غير مُثرى بمعرّف TMDB بعد' });
            const season = parseInt(req.query.season, 10) || 0, episode = parseInt(req.query.episode, 10) || 0;
            if (row.kind === 'series' && !(episode > 0)) return res.json({ success: true, items: [], providers: [], note: 'حدّد الموسم والحلقة' });
            const langs = String(req.query.lang || 'ar,en').split(',').map(normLang).filter(Boolean).slice(0, 4);
            const q = { tmdb: String(row.tmdb_id), season: String(season || 1), episode: row.kind === 'series' ? String(episode) : '', langs };

            const providers = [], items = [];
            await Promise.all(PROVIDERS.filter(p => p.enabled()).map(async (p) => {
                try { const r = await p.run(q); providers.push({ name: p.name, ok: true, count: r.length }); items.push(...r); }
                catch (e) { providers.push({ name: p.name, ok: false, error: e.message }); }
            }));
            // ترتيب: اللغة المطلوبة أولاً بترتيب الطلب، ثم الأكثر تنزيلاً، ثم تنويع المصادر
            items.sort((a, b) => langs.indexOf(a.lang) - langs.indexOf(b.lang) || (b.downloads || 0) - (a.downloads || 0));
            res.json({ success: true, items: items.filter(i => langs.includes(i.lang)).slice(0, 60), providers });
        } catch (err) {
            res.status(500).json({ success: false, message: err.message });
        }
    });

    // ----------------------------------------------------------- التنزيل
    let osToken = null; // { token, base, at }
    async function osLogin() {
        if (osToken && Date.now() - osToken.at < 20 * 3600 * 1000) return osToken;
        if (!OS_USER || !OS_PASS) throw new Error('تنزيل OpenSubtitles يحتاج OPENSUBTITLES_USER وOPENSUBTITLES_PASS في Render');
        const j = await getJson('https://api.opensubtitles.com/api/v1/login', {
            method: 'POST', headers: { 'Api-Key': OS_KEY, 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ username: OS_USER, password: OS_PASS }),
        });
        osToken = { token: j.token, at: Date.now() };
        return osToken;
    }

    async function fetchFile(p, ref) {
        if (p === 'opensubtitles') {
            if (!OS_KEY) throw new Error('OpenSubtitles غير مُفعّل');
            if (!/^\d+$/.test(ref)) throw new Error('مرجع غير صالح');
            const t = await osLogin();
            const d = await getJson('https://api.opensubtitles.com/api/v1/download', {
                method: 'POST',
                headers: { 'Api-Key': OS_KEY, Authorization: 'Bearer ' + t.token, 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({ file_id: Number(ref), sub_format: 'srt' }),
            });
            if (!d.link) throw new Error(d.message || 'لم يُرجع OpenSubtitles رابطاً (قد تكون حصة التنزيل اليومية انتهت)');
            return getBytes(d.link, { headers: { 'User-Agent': UA } });
        }
        if (p === 'subdl') {
            if (!/^\/subtitle\/[\w.\-]+\.zip$/.test(ref)) throw new Error('مرجع غير صالح');
            return unzipFirstSubtitle(await getBytes('https://dl.subdl.com' + ref, { headers: { 'User-Agent': UA } }));
        }
        if (p === 'wyzie') {
            let u; try { u = new URL(ref); } catch (e) { throw new Error('مرجع غير صالح'); }
            if (u.protocol !== 'https:' || !(u.hostname === 'wyzie.ru' || u.hostname.endsWith('.wyzie.ru'))) throw new Error('مصدر غير مسموح');
            return getBytes(u.toString(), { headers: { 'User-Agent': UA } });
        }
        throw new Error('مصدر غير معروف');
    }

    app.get(['/subs/file', '/api/subs/file'], async (req, res) => {
        try {
            const lang = normLang(req.query.lang);
            let buf = await fetchFile(String(req.query.p || ''), String(req.query.ref || ''));
            if (buf[0] === 0x50 && buf[1] === 0x4b) buf = unzipFirstSubtitle(buf); // بعض المصادر تُرجع zip
            res.json({ success: true, srt: toSrt(decodeText(buf, lang)) });
        } catch (err) {
            res.status(502).json({ success: false, message: err.message });
        }
    });

    // حالة المصادر للوحة التحكم (أيها مُفعّل)
    app.get(['/admin/subs/status', '/api/admin/subs/status'], (req, res) => res.json({
        success: true,
        providers: [
            { name: 'opensubtitles', configured: !!OS_KEY, can_download: !!(OS_KEY && OS_USER && OS_PASS) },
            { name: 'subdl', configured: !!SUBDL_KEY },
            { name: 'wyzie', configured: true, key: !!WYZIE_KEY },
        ],
    }));
};
module.exports._test = { unzipFirstSubtitle, decodeText, toSrt, normLang };
