import { getLang } from './i18n.js';

const RAWG_KEY = import.meta.env.VITE_RAWG_API_KEY;
const TMDB_KEY = import.meta.env.VITE_TMDB_API_KEY;

// Кэш словаря жанров TMDB (id -> название)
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

export async function searchMedia(query, category = 'Games') {
  const q = query.trim();
  if (q.length < 2) return [];
  const lang = getLang();

  // 1. ИГРЫ -> RAWG API
  if (category === 'Games') {
    if (!RAWG_KEY) {
      console.warn('Missing VITE_RAWG_API_KEY in .env');
      return [];
    }

    const res = await fetch(
      `https://api.rawg.io/api/games?key=${RAWG_KEY}&search=${encodeURIComponent(q)}&page_size=6`
    );
    if (!res.ok) return [];
    const data = await res.json();

    return (data.results || []).map((game) => ({
      title: game.name,
      image_url: game.background_image || '',
      genres: (game.genres || []).map((g) => g.name).join(', '),
      year: game.released ? game.released.slice(0, 4) : ''
    }));
  }

  // 2. ФИЛЬМЫ И СЕРИАЛЫ -> TMDB API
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
      genres,
      year: date ? date.slice(0, 4) : ''
    };
  });
}