// ops.js — مزامنة بين الأجهزة + تقارير تشخيص الأخطاء.
//   GET  /sync                 بيانات المزامنة لحساب الكود (تشترك فيها أجهزة الكود الواحد)
//   PUT  /sync                 { data } حفظ البيانات (الحد 300KB)
//   POST /diagnostics          تقرير خطأ من التطبيق (مخفّف: لا روابط بثّ ولا بيانات شخصية)
//   GET  /admin/diagnostics    مجمَّعة حسب الرسالة؛ DELETE /admin/diagnostics لمسحها
// الجداول في ops.sql؛ بدونها يعمل السيرفر ويرجع المزامنة «غير مفعّلة» دون أخطاء.
module.exports = function registerOps(app, { supabase }) {
    const isMissing = (e) => /schema cache|does not exist|could not find|relation/i.test(String(e && e.message));
    const MAX_SYNC_BYTES = 300 * 1024;
    // روابط البثّ فيها بيانات دخول: لا تُخزَّن في المزامنة أبداً (حتى لو أرسلها تطبيق قديم)، وتُمسح من البيانات القديمة عند القراءة
    const URL_KEYS = new Set(['primary_url', 'active_url', 'alt_url_1', 'alt_url_2', 'alt_url_3']);
    const stripUrls = (v, depth = 0) => {
        if (depth > 8) return v;
        if (Array.isArray(v)) return v.map(x => stripUrls(x, depth + 1));
        if (v && typeof v === 'object') {
            const o = {};
            for (const k of Object.keys(v)) if (!URL_KEYS.has(k)) o[k] = stripUrls(v[k], depth + 1);
            return o;
        }
        return v;
    };

    // ------------------------------------------------------------- المزامنة
    app.get(['/sync', '/api/sync'], async (req, res) => {
        try {
            const key = 'code:' + req.device.cid;
            const { data, error } = await supabase.from('app_sync').select('data, updated_at').eq('key', key).maybeSingle();
            if (error) {
                if (isMissing(error)) return res.json({ success: true, enabled: false, data: null });
                throw new Error(error.message);
            }
            res.json({ success: true, enabled: true, data: data ? stripUrls(data.data) : null, updated_at: data ? data.updated_at : null });
        } catch (err) { res.status(500).json({ success: false, message: err.message }); }
    });

    // التطبيق يرسل POST (دالة _send تدعم GET/POST) ونُبقي PUT للأدوات الأخرى
    const saveSync = async (req, res) => {
        try {
            const raw = req.body && req.body.data;
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return res.status(400).json({ success: false, message: 'بيانات غير صالحة' });
            const d = stripUrls(raw);
            if (Buffer.byteLength(JSON.stringify(d)) > MAX_SYNC_BYTES) return res.status(413).json({ success: false, message: 'بيانات المزامنة كبيرة جداً' });
            const { error } = await supabase.from('app_sync').upsert({ key: 'code:' + req.device.cid, data: d, updated_at: new Date().toISOString() }, { onConflict: 'key' });
            if (error) {
                if (isMissing(error)) return res.json({ success: true, enabled: false });
                throw new Error(error.message);
            }
            res.json({ success: true, enabled: true });
        } catch (err) { res.status(500).json({ success: false, message: err.message }); }
    };
    app.put(['/sync', '/api/sync'], saveSync);
    app.post(['/sync', '/api/sync'], saveSync);

    // ------------------------------------------------------------- تقارير الأخطاء
    const rate = new Map(); // device -> { at, n } حد 20 تقريراً/ساعة لكل جهاز
    const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
    // نمسح أي رابط قد يتسرب داخل النص (بيانات دخول البث تكون داخل الرابط)
    const scrub = (v, n) => cut(v, n).replace(/https?:\/\/[^\s"')]+/gi, (u) => { try { return new URL(u).origin + '/…'; } catch (e) { return '[url]'; } });

    app.post(['/diagnostics', '/api/diagnostics'], async (req, res) => {
        try {
            const dev = req.device, b = req.body || {};
            const k = dev.cid + ':' + dev.did, now = Date.now();
            const r = rate.get(k);
            if (r && now - r.at < 3600000) { if (++r.n > 20) return res.json({ success: true, dropped: true }); }
            else rate.set(k, { at: now, n: 1 });
            if (rate.size > 5000) for (const [kk, v] of rate) if (now - v.at > 3600000) rate.delete(kk);

            const ctx = b.context && typeof b.context === 'object' && !Array.isArray(b.context) ? b.context : {};
            const safeCtx = {};
            Object.keys(ctx).slice(0, 12).forEach(x => { safeCtx[cut(x, 40)] = scrub(ctx[x], 200); });
            const { error } = await supabase.from('app_errors').insert({
                code_id: String(dev.cid), device_id: cut(dev.did, 80),
                type: ['error', 'player', 'network', 'security'].includes(b.type) ? b.type : 'error',
                message: scrub(b.message, 300), stack: scrub(b.stack, 3000), context: safeCtx,
                app_version: cut(b.app_version, 20), platform: cut(b.platform, 60),
            });
            if (error && !isMissing(error)) throw new Error(error.message);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ success: false, message: err.message }); }
    });

    app.get(['/admin/diagnostics', '/api/admin/diagnostics'], async (req, res) => {
        try {
            const type = String(req.query.type || '');
            let q = supabase.from('app_errors').select('id, type, message, stack, context, app_version, platform, device_id, created_at')
                .order('created_at', { ascending: false }).limit(500);
            if (type) q = q.eq('type', type);
            const { data, error } = await q;
            if (error) {
                if (isMissing(error)) return res.json({ success: true, enabled: false, groups: [], total: 0 });
                throw new Error(error.message);
            }
            const groups = new Map();
            (data || []).forEach(r => {
                const key = r.type + '|' + r.message;
                let g = groups.get(key);
                if (!g) { g = { type: r.type, message: r.message, stack: r.stack, context: r.context, count: 0, devices: new Set(), versions: new Set(), last: r.created_at }; groups.set(key, g); }
                g.count++; g.devices.add(r.device_id); if (r.app_version) g.versions.add(r.app_version);
            });
            const out = [...groups.values()].map(g => ({ ...g, devices: g.devices.size, versions: [...g.versions].slice(0, 5) }))
                .sort((a, b) => b.count - a.count).slice(0, 60);
            res.json({ success: true, enabled: true, total: (data || []).length, groups: out });
        } catch (err) { res.status(500).json({ success: false, message: err.message }); }
    });

    app.delete(['/admin/diagnostics', '/api/admin/diagnostics'], async (req, res) => {
        try {
            const { error } = await supabase.from('app_errors').delete().gte('id', 0);
            if (error) throw new Error(error.message);
            res.json({ success: true });
        } catch (err) { res.status(500).json({ success: false, message: err.message }); }
    });
};
