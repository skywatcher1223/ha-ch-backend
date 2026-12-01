'use strict';
// TMDB catalogue proxy for HA TV. TMDB credentials remain server-side.
module.exports = function registerTmdbCatalog(app, { tmdb, hasTmdb, TMDB_IMG }) {
  const cache = new Map();
  const TTL = 5 * 60 * 1000;
  const cached = async (key, fn) => {
    const old = cache.get(key);
    if (old && Date.now() - old.at < TTL) return old.value;
    const value = await fn();
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 500) {
      const first = cache.keys().next().value;
      if (first) cache.delete(first);
    }
    return value;
  };
  const kindPath = kind => kind === 'series' ? 'tv' : 'movie';
  const norm = (r, kind) => {
    const series = kind === 'series';
    const date = series ? r.first_air_date : r.release_date;
    return {
      id: String(r.id), tmdb_id: Number(r.id), kind, tmdb_catalog: true,
      name: r.title || r.name || r.original_title || r.original_name || 'بدون عنوان',
      logo_url: r.poster_path ? TMDB_IMG + 'w500' + r.poster_path : '',
      backdrop_url: r.backdrop_path ? TMDB_IMG + 'w1280' + r.backdrop_path : '',
      year: date ? Number(String(date).slice(0, 4)) || null : null,
      rating: Number(r.vote_average) || 0, lang: r.original_language || '',
      plot: r.overview || '', genres: Array.isArray(r.genre_ids) ? r.genre_ids.join(',') : '',
      popularity: Number(r.popularity) || 0, adult: !!r.adult,
      original_name: r.original_title || r.original_name || '',
    };
  };
  const genresFor = async kind => {
    const d = await cached('genres:' + kind, () => tmdb('/genre/' + kindPath(kind) + '/list'));
    return (d.genres || []).map(g => ({ id: g.id, name: g.name }));
  };
  const sortMap = (sort, kind) => ({
    new: kind === 'series' ? 'first_air_date.desc' : 'primary_release_date.desc',
    views: 'popularity.desc', rating: 'vote_average.desc', name: kind === 'series' ? 'name.asc' : 'title.asc'
  }[sort] || 'popularity.desc');

  app.get(['/tmdb/catalog', '/api/tmdb/catalog'], async (req, res) => {
    try {
      if (!hasTmdb()) return res.status(503).json({ success: false, message: 'لم يتم ضبط TMDB_TOKEN في إعدادات Backend على Render' });
      const kind = req.query.kind === 'series' ? 'series' : 'movie';
      const page = Math.max(1, Math.min(500, parseInt(req.query.page, 10) || 1));
      const query = String(req.query.q || '').trim().slice(0, 100);
      const year = parseInt(req.query.year, 10) || 0;
      const language = /^[a-z]{2}$/i.test(String(req.query.lang || '')) ? String(req.query.lang) : '';
      const genre = parseInt(req.query.genre, 10) || 0;
      const minRating = Math.max(0, Math.min(10, Number(req.query.min_rating) || 0));
      const sort = String(req.query.sort || 'views');
      const path = query ? '/search/' + kindPath(kind) : '/discover/' + kindPath(kind);
      const params = query
        ? { query, page, include_adult: false, ...(year ? (kind === 'series' ? { first_air_date_year: year } : { year }) : {}) }
        : { page, sort_by: sortMap(sort, kind), include_adult: false, ...(year ? (kind === 'series' ? { first_air_date_year: year } : { primary_release_year: year }) : {}), ...(language ? { with_original_language: language } : {}), ...(genre ? { with_genres: genre } : {}), ...(minRating ? { 'vote_average.gte': minRating, 'vote_count.gte': 10 } : {}) };
      const [d, genres] = await Promise.all([
        cached('catalog:' + kind + ':' + JSON.stringify(params), () => tmdb(path, params)),
        genresFor(kind)
      ]);
      const data = (d.results || []).filter(x => !x.adult)
        .filter(x => !query || (!genre || (x.genre_ids || []).includes(genre)))
        .filter(x => !query || !language || x.original_language === language)
        .filter(x => !query || !minRating || Number(x.vote_average || 0) >= minRating)
        .map(x => norm(x, kind));
      res.json({ success: true, data, page: d.page || page, total_pages: Math.min(500, d.total_pages || 1), total: d.total_results || data.length, genres });
    } catch (e) {
      res.status(502).json({ success: false, message: 'تعذّر جلب مكتبة TMDB: ' + e.message });
    }
  });

  app.get(['/tmdb/details/:kind/:id', '/api/tmdb/details/:kind/:id'], async (req, res) => {
    try {
      if (!hasTmdb()) return res.status(503).json({ success: false, message: 'TMDB_TOKEN غير مضبوط' });
      const kind = req.params.kind === 'series' ? 'series' : 'movie';
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'TMDB ID غير صالح' });
      const type = kindPath(kind);
      const d = await cached('details:' + kind + ':' + id, async () => {
        let x = await tmdb('/' + type + '/' + id, { append_to_response: 'credits,videos,recommendations' });
        if (!x.overview) {
          try { const en = await tmdb('/' + type + '/' + id, { language: 'en-US' }); x.overview = en.overview || ''; } catch (_) {}
        }
        return x;
      });
      const credits = d.credits || {};
      const cast = (credits.cast || []).slice(0, 20).map(p => ({ id: p.id, name: p.name, character: p.character || '', photo: p.profile_path ? TMDB_IMG + 'w185' + p.profile_path : '' }));
      const directors = (credits.crew || []).filter(p => p.job === 'Director' || (kind === 'series' && p.job === 'Executive Producer')).slice(0, 5).map(p => p.name);
      const trailers = (d.videos && d.videos.results || []).filter(v => v.site === 'YouTube' && ['Trailer', 'Teaser'].includes(v.type)).slice(0, 5).map(v => ({ label: v.name || 'Trailer', url: 'https://www.youtube.com/watch?v=' + v.key }));
      const similar = (d.recommendations && d.recommendations.results || []).slice(0, 20).map(x => norm(x, kind));
      const date = kind === 'series' ? d.first_air_date : d.release_date;
      res.json({ success: true, item: {
        ...norm(d, kind), plot: d.overview || '', tagline: d.tagline || '',
        runtime: d.runtime || (d.episode_run_time && d.episode_run_time[0]) || null,
        genres: (d.genres || []).map(g => g.name).join(', '),
        poster_hd: d.poster_path ? TMDB_IMG + 'w780' + d.poster_path : '',
        backdrop_hd: d.backdrop_path ? TMDB_IMG + 'w1280' + d.backdrop_path : '',
        vote_average: d.vote_average || 0, vote_count: d.vote_count || 0,
        status: d.status || '', certification: '',
        season_count: d.number_of_seasons || 0, seasons: (d.seasons || []).filter(s => s.season_number > 0).map(s => ({ season: s.season_number, name: s.name, episode_count: s.episode_count, air_date: s.air_date, poster: s.poster_path ? TMDB_IMG + 'w342' + s.poster_path : '' })),
        cast, directors, director_people: (credits.crew || []).filter(p => p.job === 'Director').slice(0, 5).map(p => ({ id: p.id, name: p.name, photo: p.profile_path ? TMDB_IMG + 'w185' + p.profile_path : '' })),
        trailers, sources: [], similar, release_date: date || ''
      }});
    } catch (e) {
      res.status(502).json({ success: false, message: 'تعذّر جلب تفاصيل TMDB: ' + e.message });
    }
  });

  app.get(['/tmdb/season/:id/:season', '/api/tmdb/season/:id/:season'], async (req, res) => {
    try {
      if (!hasTmdb()) return res.status(503).json({ success: false, message: 'TMDB_TOKEN غير مضبوط' });
      const id = Number(req.params.id), season = Number(req.params.season);
      if (!Number.isSafeInteger(id) || id <= 0 || !Number.isInteger(season) || season < 0 || season > 100) return res.status(400).json({ success: false, message: 'معرّف الموسم غير صالح' });
      const d = await cached('season:' + id + ':' + season, () => tmdb('/tv/' + id + '/season/' + season));
      const episodes = (d.episodes || []).map(e => ({
        id: `${id}-${season}-${e.episode_number}`, kind: 'episode', tmdb_id: id,
        season, episode_num: e.episode_number, title: e.name || `الحلقة ${e.episode_number}`,
        plot: e.overview || '', logo_url: e.still_path ? TMDB_IMG + 'w500' + e.still_path : '',
        year: e.air_date ? Number(e.air_date.slice(0, 4)) : null,
        rating: Number(e.vote_average) || 0, runtime: e.runtime || 0,
        duration_secs: (Number(e.runtime) || 0) * 60, series_row_id: id,
        series_name: d.name || '', stream_sources: []
      }));
      res.json({ success: true, season, name: d.name || '', episodes });
    } catch (e) {
      res.status(502).json({ success: false, message: 'تعذّر جلب حلقات الموسم: ' + e.message });
    }
  });
};
