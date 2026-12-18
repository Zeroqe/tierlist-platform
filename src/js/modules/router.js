import { listPath, parseListUrl, setPageMetadata } from './list-url.js';
import { closeModal } from './modal.js';
import { hasDraft } from './drafts.js';
import { extractTierlistId } from '../supabase.js';
import { state } from './store.js';
import { renderLegalView } from './legal.js';
import { renderUserProfileView } from './profile.js';
import { renderFeedView } from './feed.js';
import { loadAndRenderList } from './board.js';

/* ---------- ROUTER ---------- */
let renderedUrl;

export function navigateList(id, replace = false, { draftId, compareSource, template } = {}) {
  const path = listPath(id) + (template ? '?template=1' : '');
  history[replace ? 'replaceState' : 'pushState']({ draftId, compareSource }, '', path);
  route();
}

export function onLocationChange() {
  // A single history traversal can fire both popstate and hashchange.
  if (renderedUrl === window.location.href) return;
  closeModal();
  route();
}

export function route() {
  const { href, pathname, hash } = window.location;
  const listMatch = parseListUrl(href);
  if (listMatch && (hash.startsWith('#/') || pathname.endsWith('/'))) {
    history.replaceState(history.state, '', listMatch.path);
  } else if (!listMatch && hash.startsWith('#/') && pathname !== '/') {
    history.replaceState(history.state, '', hash === '#/' ? '/' : '/' + hash);
  }
  renderedUrl = window.location.href;
  if (!listMatch) setPageMetadata();
  const draft = hash.match(/^#\/draft\/(draft-(?:new-)?[a-f0-9-]+)$/i);
  if (draft) return loadAndRenderList(draft[1]);
  const userMatch = hash.match(/^#\/u\/([^/?#]+)$/i);

  if (hash === '#/privacy' || hash === '#/terms' || hash === '#/dmca') {
    state.activeListState = null;
    renderLegalView(hash.slice(2));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (listMatch) {
    const draftId = history.state?.draftId;
    if (draftId === 'draft-' + listMatch.id && hasDraft(draftId)) {
      return loadAndRenderList(draftId);
    }
    const queryParams = listMatch.params;
    const compareTargetId = extractTierlistId(
      queryParams.get('compare') || queryParams.get('vs') || ''
    );
    const isSpoilerFreeTemplate = queryParams.get('template') === '1';
    loadAndRenderList(listMatch.id, { autoCompareTargetId: compareTargetId, isSpoilerFreeTemplate,
      compareSource: history.state?.compareSource });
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
