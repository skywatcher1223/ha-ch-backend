'use strict';
// TMDB catalogue routes. Credentials stay on the backend; no Supabase schema changes.
module.exports = function registerTmdbCatalog(app, { tmdb, hasTmdb, TMDB_IMG }) {
  const cache = new Map();
  const TTL = 5 * 60 * 1000;
  async function cached(key, fn) {
    const old = cache.get(key);
    if (old && Date.now() - old.at < TTL) return old.value;
    const value = await fn();
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return value;
  }
  const apiKind = kind => kind === 'series' ? 'tv' : 'movie';
  const norm = (r, kind) => {
    const date = kind === 'series' ? r.first_air_date : r.release_date;
    return {
      id: String(r.id), tmdb_id: Number(r.id), tmdb_catalog: true, kind,
      name: r.title || r.name || r.original_title || r.original_name || 'بدون عنوان',
      logo_url: r.poster_path ? TMDB_IMG + 'w500' + r.poster_path : '',
      backdrop_url: r.backdrop_path ? TMDB_IMG + 'w1280' + r.backdrop_path : '',
      year: date ? Number(String(date).slice(0, 4)) || null : null,
      rating: Number(r.vote_average) || 0, lang: r.original_language || '',
      plot: r.overview || '', genres: (r.genre_ids || []).join(','),
      popularity: Number(r.popularity) || 0, release_date: date || '', views: 0,
    };
  };
  const genreList = async kind => cached('genres:' + kind, async () => {
    const d = await tmdb('/genre/' + apiKind(kind) + '/list');
    return d.genres || [];
  });
  app.get(['/tmdb/catalog', '/api/tmdb/catalog'], async (req, res) => {
    try {
      if (!hasTmdb()) return res.status(503).json({ success: false, message: 'TMDB_TOKEN غير مضبوط في Backend' });
      const kind = req.query.kind === 'series' ? 'series' : 'movie';
      const type = apiKind(kind);
      const page = Math.max(1, Math.min(500, parseInt(req.query.page, 10) || 1));
      const sort = String(req.query.sort || 'new');
      const q = String(req.query.q || '').trim().slice(0, 100);
      const year = parseInt(req.query.year, 10) || 0;
      const lang = /^[a-z]{2}$/i.test(String(req.query.lang || '')) ? String(req.query.lang).toLowerCase() : '';
      const minRating = Math.max(0, Math.min(10, Number(req.query.min_rating) || 0));
      const genres = await genreList(kind);
      let genre = String(req.query.genre || req.query.cat || '').trim();
      if (genre && !/^\d+$/.test(genre)) {
        const found = genres.find(g => String(g.name).toLowerCase() === genre.toLowerCase());
        genre = found ? String(found.id) : '';
      }
      const today = new Date().toISOString().slice(0, 10);
      const dateField = kind === 'series' ? 'first_air_date' : 'primary_release_date';
      const params = { page, include_adult: false };
      let path;
      if (q) {
        path = '/search/' + type;
        params.query = q;
        if (year) params[kind === 'series' ? 'first_air_date_year' : 'year'] = year;
      } else {
        path = '/discover/' + type;
        params.sort_by = sort === 'name' ? (kind === 'series' ? 'name.asc' : 'title.asc')
          : sort === 'rating' ? 'vote_average.desc' : sort === 'upcoming' ? dateField + '.asc'
          : sort === 'new' ? dateField + '.desc' : 'popularity.desc';
        if (sort === 'upcoming') params[dateField + '.gte'] = today;
        else if (kind === 'series') params['first_air_date.lte'] = today;
        else params['primary_release_date.lte'] = today;
        if (year) params[kind === 'series' ? 'first_air_date_year' : 'primary_release_year'] = year;
        if (lang) params.with_original_language = lang;
        if (genre) params.with_genres = genre;
        if (minRating) { params['vote_average.gte'] = minRating; params['vote_count.gte'] = 10; }
      }
      const d = await cached('catalog:' + kind + ':' + JSON.stringify(params), () => tmdb(path, params));
      let results = (d.results || []).filter(x => !x.adult);
      if (q && sort === 'upcoming') results = results.filter(x => String((kind === 'series' ? x.first_air_date : x.release_date) || '') >= today);
      if (q && lang) results = results.filter(x => x.original_language === lang);
      if (q && genre) results = results.filter(x => (x.genre_ids || []).includes(Number(genre)));
      if (q && minRating) results = results.filter(x => Number(x.vote_average || 0) >= minRating);
      const data = results.map(x => norm(x, kind));
      res.json({ success: true, data, page: d.page || page, total: d.total_results || data.length,
        total_pages: Math.min(500, d.total_pages || 1), categories: genres.map(g => ({ id: g.id, name: g.name, count: 0 })),
        genres: genres.map(g => g.name), years: Array.from({length: 2033 - 1950 + 1}, (_, i) => 2033 - i),
        langs: ['ar','en','fr','tr','es','de','it','hi','ko','ja','zh','ru'] });
    } catch (e) {
      res.status(502).json({ success: false, message: 'فشل جلب TMDB: ' + e.message });
    }
  });
  app.get(['/tmdb/details/:kind/:id', '/api/tmdb/details/:kind/:id'], async (req, res) => {
    try {
      if (!hasTmdb()) return res.status(503).json({ success: false, message: 'TMDB_TOKEN غير مضبوط' });
      const kind = req.params.kind === 'series' ? 'series' : 'movie';
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'TMDB ID غير صالح' });
      const type = apiKind(kind);
      const d = await cached('details:' + kind + ':' + id, () => tmdb('/' + type + '/' + id, { append_to_response: 'credits,videos,recommendations' }));
      const credits = d.credits || {};
      const cast = (credits.cast || []).slice(0, 20).map(p => ({ id: p.id, name: p.name, character: p.character || '', photo: p.profile_path ? TMDB_IMG + 'w185' + p.profile_path : '' }));
      const directors = (credits.crew || []).filter(p => p.job === 'Director' || (kind === 'series' && p.job === 'Executive Producer')).slice(0, 5).map(p => p.name);
      const trailers = ((d.videos || {}).results || []).filter(v => v.site === 'YouTube' && ['Trailer','Teaser'].includes(v.type)).slice(0, 5).map(v => ({ label: v.name || 'Trailer', url: 'https://www.youtube.com/watch?v=' + v.key }));
      const date = kind === 'series' ? d.first_air_date : d.release_date;
      const item = { ...norm(d, kind), plot: d.overview || '', tagline: d.tagline || '', runtime: d.runtime || (d.episode_run_time || [])[0] || 0,
        genres: (d.genres || []).map(g => g.name).join(', '), poster_hd: d.poster_path ? TMDB_IMG + 'w780' + d.poster_path : '', backdrop_hd: d.backdrop_path ? TMDB_IMG + 'w1280' + d.backdrop_path : '', vote_average: Number(d.vote_average) || 0, vote_count: Number(d.vote_count) || 0, certification: '', cast, directors, trailers, sources: [], similar: ((d.recommendations || {}).results || []).slice(0, 20).map(x => norm(x, kind)),
        seasons: (d.seasons || []).filter(s => s.season_number > 0).map(s => ({ season: s.season_number, name: s.name, episode_count: s.episode_count, air_date: s.air_date, poster: s.poster_path ? TMDB_IMG + 'w342' + s.poster_path : '' })), release_date: date || '' };
      res.json({ success: true, item, ...item });
    } catch (e) { res.status(502).json({ success: false, message: 'فشل جلب تفاصيل TMDB: ' + e.message }); }
  });
  app.get(['/tmdb/season/:id/:season', '/api/tmdb/season/:id/:season'], async (req, res) => {
    try {
      if (!hasTmdb()) return res.status(503).json({ success: false, message: 'TMDB_TOKEN غير مضبوط' });
      const id = Number(req.params.id), season = Number(req.params.season);
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isInteger(season) || season < 0) return res.status(400).json({ success: false, message: 'بيانات الموسم غير صالحة' });
      const d = await cached('season:' + id + ':' + season, () => tmdb('/tv/' + id + '/season/' + season));
      const episodes = (d.episodes || []).map(e => ({ id: `${id}-${season}-${e.episode_number}`, kind: 'episode', tmdb_id: id, season, episode_num: e.episode_number,
        name: e.name || `الحلقة ${e.episode_number}`, plot: e.overview || '', logo_url: e.still_path ? TMDB_IMG + 'w500' + e.still_path : '',
        year: e.air_date ? Number(e.air_date.slice(0,4)) : null, rating: Number(e.vote_average) || 0, runtime: e.runtime || 0, duration_secs: (e.runtime || 0) * 60 }));
      res.json({ success: true, season, name: d.name || '', episodes });
    } catch (e) { res.status(502).json({ success: false, message: 'فشل جلب الحلقات: ' + e.message }); }
  });
};
