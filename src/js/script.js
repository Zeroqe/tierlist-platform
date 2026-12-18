import { supabase, getCurrentUser } from './supabase.js';
import { getLang, setLang } from './i18n.js';
import { modalEl, state } from './modules/store.js';
import { renderFooter } from './modules/legal.js';
import { closeModal } from './modules/modal.js';
import { syncCurrentUserProfile, renderHeader, resumeSignupDraft } from './modules/auth.js';
import { onLocationChange, route } from './modules/router.js';

modalEl.addEventListener('click', (e) => {
  if (e.target.hasAttribute('data-close-modal')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalEl.classList.contains('is-open')) closeModal();
});
window.addEventListener('hashchange', onLocationChange);
window.addEventListener('popstate', onLocationChange);

async function init() {
  setLang(getLang());
  state.currentUser = await getCurrentUser();
  await syncCurrentUserProfile();
  renderHeader();
  renderFooter();
  if (!(await resumeSignupDraft())) route();

  supabase.auth.onAuthStateChange((_event, session) => {
    state.currentUser = session?.user || null;
    // Let Auth release its session lock before querying profiles.
    setTimeout(async () => {
      await syncCurrentUserProfile();
      renderHeader();
    }, 0);
  });
}

init();
