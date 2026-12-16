import { extractTierlistId } from '../supabase.js';
import { state } from './store.js';
import { renderLegalView } from './legal.js';
import { renderUserProfileView } from './profile.js';
import { renderFeedView } from './feed.js';
import { loadAndRenderList } from './board.js';

/* ---------- ROUTER ---------- */
export function route() {
  const hash = window.location.hash || '#/';
  const listMatch = hash.match(/^#\/list\/([0-9a-f-]+)(?:\?(.*))?$/i);
  const userMatch = hash.match(/^#\/u\/([^/?#]+)$/i);

  if (hash === '#/privacy' || hash === '#/terms' || hash === '#/dmca') {
    state.activeListState = null;
    renderLegalView(hash.slice(2));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (listMatch) {
    const queryParams = new URLSearchParams(listMatch[2] || '');
    const compareTargetId = extractTierlistId(
      queryParams.get('compare') || queryParams.get('vs') || ''
    );
    const isSpoilerFreeTemplate = queryParams.get('template') === '1';
    loadAndRenderList(listMatch[1], { autoCompareTargetId: compareTargetId, isSpoilerFreeTemplate });
  } else if (hash === '#/me') {
    state.activeListState = null;
    renderUserProfileView('__me__');
  } else if (userMatch) {
    state.activeListState = null;
    renderUserProfileView(decodeURIComponent(userMatch[1]));
  } else {
    state.activeListState = null;
    renderFeedView();
  }
}
