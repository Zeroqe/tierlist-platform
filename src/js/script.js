import { supabase, getCurrentUser } from './supabase.js';
import { getLang, setLang } from './i18n.js';
import { modalEl, state } from './modules/store.js';
import { renderFooter } from './modules/legal.js';
import { closeModal } from './modules/modal.js';
import { syncCurrentUserProfile, renderHeader } from './modules/auth.js';
import { route } from './modules/router.js';

modalEl.addEventListener('click', (e) => {
  if (e.target.hasAttribute('data-close-modal')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalEl.classList.contains('is-open')) closeModal();
});
window.addEventListener('hashchange', route);

async function init() {
  setLang(getLang());
  state.currentUser = await getCurrentUser();
  await syncCurrentUserProfile();
  renderHeader();
  renderFooter();
  route();

  supabase.auth.onAuthStateChange(async (_event, session) => {
    state.currentUser = session?.user || null;
    await syncCurrentUserProfile();
    renderHeader();
  });
}

init();
