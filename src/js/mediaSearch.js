import { getLang } from './i18n.js';

const RAWG_KEY = import.meta.env.VITE_RAWG_API_KEY;
const TMDB_KEY = import.meta.env.VITE_TMDB_API_KEY;

const tmdbGenresCache = {
  en: null,
  ru: null
};

async function getTmdbGenreMap(lang) {
  const code = lang === 'ru' ? 'ru' : 'en';
  if (tmdbGenresCache[code]) return tmdbGenresCache[code];

  const apiLang = code === 'ru' ? 'ru-RU' : 'en-US';
  const [movieRes, tvRes] = await Promise.all([
    fetch(`https://api.themoviedb.org/3/genre/movie/list?api_key=${TMDB_KEY}&language=${apiLang}`),
    fetch(`https://api.themoviedb.org/3/genre/tv/list?api_key=${TMDB_KEY}&language=${apiLang}`)
  ]);

  const map = {};
  if (movieRes.ok) {
    const data = await movieRes.json();
    (data.genres || []).forEach((g) => (map[g.id] = g.name));
  }
  if (tvRes.ok) {
    const data = await tvRes.json();
    (data.genres || []).forEach((g) => (map[g.id] = g.name));
  }

  tmdbGenresCache[code] = map;
  return map;
}

/* Поиск вертикальных постеров Steam 600x900 через CheapShark (без ключа и без CORS) */
async function fetchSteamPosterMap(query) {
  try {
    const res = await fetch(
      `https://www.cheapshark.com/api/1.0/games?title=${encodeURIComponent(query)}&limit=15`
    );
    if (!res.ok) return {};
    const list = await res.json();
    const map = {};

    for (const item of list) {
      if (!item.steamAppID || !item.external) continue;
      const norm = item.external.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!map[norm]) {
        map[norm] = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${item.steamAppID}/library_600x900.jpg`;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function searchMedia(query, category = 'Games') {
  const q = query.trim();
  if (q.length < 2) return [];
  const lang = getLang();

  // 1. ИГРЫ -> RAWG (жанры + метаданные) + Steam 600x900 (вертикальные обложки)
  if (category === 'Games') {
    if (!RAWG_KEY) {
      console.warn('Missing VITE_RAWG_API_KEY in .env');
      return [];
    }

    const [rawgRes, steamMap] = await Promise.all([
      fetch(`https://api.rawg.io/api/games?key=${RAWG_KEY}&search=${encodeURIComponent(q)}&page_size=6`),
      fetchSteamPosterMap(q)
    ]);

    if (!rawgRes.ok) return [];
    const data = await rawgRes.json();

    const steamEntries = Object.entries(steamMap);

    return (data.results || []).map((game) => {
      const normName = game.name.toLowerCase().replace(/[^a-z0-9]/g, '');
      let verticalPoster = steamMap[normName] || '';

      if (!verticalPoster && normName.length >= 3) {
        const matched = steamEntries.find(
          ([k]) => k.includes(normName) || normName.includes(k)
        );
        if (matched) verticalPoster = matched[1];
      }

      return {
        title: game.name,
        image_url: verticalPoster || game.background_image || '',
        fallback_url: verticalPoster ? (game.background_image || '') : '',
        genres: (game.genres || []).map((g) => g.name).join(', '),
        year: game.released ? game.released.slice(0, 4) : ''
      };
    });
  }

  // 2. ФИЛЬМЫ И СЕРИАЛЫ -> TMDB API (уже вертикальные постеры w500)
  if (!TMDB_KEY) {
    console.warn('Missing VITE_TMDB_API_KEY in .env');
    return [];
  }

  const endpoint = category === 'TV Series' ? 'tv' : 'movie';
  const apiLang = lang === 'ru' ? 'ru-RU' : 'en-US';

  const [searchRes, genreMap] = await Promise.all([
    fetch(
      `https://api.themoviedb.org/3/search/${endpoint}?api_key=${TMDB_KEY}&language=${apiLang}&query=${encodeURIComponent(q)}&page=1`
    ),
    getTmdbGenreMap(lang)
  ]);

  if (!searchRes.ok) return [];
  const data = await searchRes.json();

  return (data.results || []).slice(0, 6).map((item) => {
    const title = item.title || item.name || q;
    const date = item.release_date || item.first_air_date || '';
    const genres = (item.genre_ids || [])
      .map((id) => genreMap[id])
      .filter(Boolean)
      .join(', ');

    return {
      title,
      image_url: item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : '',
      fallback_url: '',
      genres,
      year: date ? date.slice(0, 4) : ''
    };
  });
}