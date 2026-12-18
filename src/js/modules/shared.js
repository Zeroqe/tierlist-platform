import { listPath } from './list-url.js';
import { getLang, t } from '../i18n.js';
import { DEFAULT_TIERS } from './store.js';
import { notifySaveStatus } from './undo.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function tr(enText, ruText) {
  return getLang() === 'ru' ? ruText : enText;
}

export function supportLink() {
  return `<a class="support-link" href="https://ko-fi.com/zeroqe" target="_blank" rel="noopener noreferrer">
    ☕ ${tr('Support the project', 'Поддержать проект')}
  </a>`;
}

export function isTouchDevice() {
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 768;
}

export function getListVisibility(list) {
  if (list?.visibility === 'friends' || list?.visibility === 'public' || list?.visibility === 'unlisted' || list?.visibility === 'private') {
    return list.visibility;
  }
  return list?.is_public === false ? 'unlisted' : 'public';
}

export function getVisibilityBadgeHtml(visibility, extraStyle = '') {
  const styleAttr = extraStyle ? `style="${extraStyle}"` : '';
  if (visibility === 'friends') {
    return `<span class="hud-card__badge-unlisted" ${styleAttr}>👥 ${tr('Friends only', 'Только для друзей')}</span>`;
  }
  if (visibility === 'private') {
    return `<span class="hud-card__badge-private" ${styleAttr}>🔒 ${tr('Private', 'Закрытый')}</span>`;
  }
  if (visibility === 'unlisted') {
    return `<span class="hud-card__badge-unlisted" ${styleAttr}>🔗 ${tr('Link only', 'По ссылке')}</span>`;
  }
  return '';
}

export function getCleanListUrl(listId) {
  return window.location.origin + listPath(listId);
}

export function getNoSpoilerTemplateUrl(listId) {
  return `${getCleanListUrl(listId)}?template=1`;
}

export function copyShareUrl(url = window.location.href, customMsg = '') {
  const msg = customMsg || `✓ ${tr('Link copied!', 'Ссылка скопирована!')}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      notifySaveStatus('saved', msg);
    });
  } else {
    prompt(tr('Copy link:', 'Скопируй ссылку:'), url);
  }
}

export function isItemContain(item) {
  return String(item?.image_url || '').includes('#contain');
}

export function getCleanImageUrl(url) {
  return String(url || '').replace(/#contain$/i, '').trim();
}

export function applyImageFitTag(url, fit) {
  const clean = getCleanImageUrl(url);
  if (!clean) return null;
  return fit === 'contain' ? `${clean}#contain` : clean;
}

export function getThumbImageUrl(url) {
  const clean = getCleanImageUrl(url);
  if (!clean) return '';
  if (clean.startsWith('data:')) return clean;
  if (clean.includes('media.rawg.io/media/games/')) {
    return clean.replace('media.rawg.io/media/games/', 'media.rawg.io/media/resize/420/-/games/');
  }
  if (clean.includes('media.rawg.io/media/screenshots/')) {
    return clean.replace('media.rawg.io/media/screenshots/', 'media.rawg.io/media/resize/420/-/screenshots/');
  }
  if (clean.includes('image.tmdb.org/t/p/original/')) {
    return clean.replace('image.tmdb.org/t/p/original/', 'image.tmdb.org/t/p/w342/');
  }
  return clean;
}

export function formatCssBgVar(url) {
  if (!url) return '';
  const safe = String(url).replace(/["\\]/g, '\\$&');
  return `--bg-url: url("${safe}");`;
}

export function getListTiers(list) {
  if (Array.isArray(list?.tiers) && list.tiers.length > 0) {
    return list.tiers;
  }
  return DEFAULT_TIERS.map((x) => ({ ...x }));
}

export function getContrastTextColor(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '#07080b';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#07080b' : '#ffffff';
}

export function formatCategory(cat) {
  if (cat === 'Games') return t('catGames');
  if (cat === 'Movies') return t('catMovies');
  if (cat === 'TV Series') return t('catSeries');
  if (cat === 'Other') return t('catOther');
  return cat;
}

export function getListItemsCount(list) {
  const arr = list.tier_items || [];
  if (arr.length === 1 && typeof arr[0]?.count === 'number') return arr[0].count;
  return arr.length;
}
