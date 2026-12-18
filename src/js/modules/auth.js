import { isDraft, hasDraft, transferDraft, fetchTierlistDetails } from './drafts.js';
import { supabase, getCurrentUser, signInWithEmail, signUpWithEmail, signOut } from '../supabase.js';
import { getLang, setLang, t } from '../i18n.js';
import { headerControlsEl, headerSubtitleEl, state } from './store.js';
import { escapeHtml, tr, getCleanListUrl } from './shared.js';
import { openHowToUseModal } from './guide.js';
import { renderFooter } from './legal.js';
import { openModal, closeModal } from './modal.js';
import { navigateList, route } from './router.js';

export async function syncCurrentUserProfile() {
  if (!state.currentUser) {
    state.currentProfile = null;
    return;
  }
  const { data } = await supabase
    .from('profiles')
    .select('id, username, display_name, bio')
    .eq('id', state.currentUser.id)
    .single();
  state.currentProfile = data || null;
}

/* ---------- HEADER ---------- */
export function renderHeader() {
  if (headerSubtitleEl) headerSubtitleEl.textContent = t('subtitle');
  const lang = getLang();

  const username = state.currentProfile?.username || state.currentUser?.user_metadata?.username;
  const profileLabel = username ? `@${username}` : tr('Profile', 'Профиль');

  const authHtml = state.currentUser
    ? `${
        username
          ? `<a href="#/u/${encodeURIComponent(username)}" class="btn-hud" style="border-color:rgba(204,255,0,0.5); color:#ccff00;">${escapeHtml(profileLabel)}</a>`
          : `<button type="button" class="btn-hud" id="openMyProfileBtn" style="border-color:rgba(204,255,0,0.5); color:#ccff00;">${escapeHtml(profileLabel)}</button>`
      }
       <button type="button" class="btn-hud" id="signOutBtn">${t('signOutBtn')}</button>`
    : `<button type="button" class="btn-hud" id="openAuthBtn">${t('signInBtn')}</button>`;

  headerControlsEl.innerHTML = `
    <div class="header-actions">
      <button type="button" class="btn-hud" id="openHowToBtn" style="border-color:rgba(204,255,0,0.4); color:#ccff00;">
        ? ${tr('Guide', 'Инструкция')}
      </button>
      <div class="size-switch">
        <button type="button" class="size-switch__btn ${lang === 'en' ? 'is-active' : ''}" data-set-lang="en">EN</button>
        <button type="button" class="size-switch__btn ${lang === 'ru' ? 'is-active' : ''}" data-set-lang="ru">RU</button>
      </div>
      ${authHtml}
    </div>
  `;

  document.getElementById('openHowToBtn')?.addEventListener('click', openHowToUseModal);

  headerControlsEl.querySelectorAll('[data-set-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.setLang);
      renderHeader();
      renderFooter();
      route();
    });
  });

  document.getElementById('openMyProfileBtn')?.addEventListener('click', () => {
    window.location.hash = '#/me';
  });
  document.getElementById('openAuthBtn')?.addEventListener('click', () => openAuthModal('signin'));
  document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    await signOut();
    state.currentUser = null;
    state.currentProfile = null;
    renderHeader();
    route();
  });
}

/* ---------- AUTH MODAL ---------- */
const pendingKey = 'tl_pending_signup_draft';

export async function saveDraftToProfile(id, visibility) {
  openModal(`<p>${tr('Saving your draft…', 'Сохраняем черновик…')}</p>`);
  try {
    const { list: { compareSource } } = await fetchTierlistDetails(id);
    const savedId = await transferDraft(id, visibility);
    closeModal();
    navigateList(savedId, true, { compareSource });
    if (visibility === 'unlisted') {
      openModal(`<h2 class="modal__title">${tr('Share link', 'Поделиться ссылкой')}</h2>
        <input class="feed-search" readonly value="${escapeHtml(getCleanListUrl(savedId))}">
        <button class="btn-hud" id="copyDraftLink">${tr('Copy link', 'Копировать ссылку')}</button>`);
      const btn = document.getElementById('copyDraftLink');
      btn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(getCleanListUrl(savedId));
          btn.textContent = tr('Copied!', 'Скопировано!');
        } catch { btn.previousElementSibling.select(); }
      };
    }
  } catch (error) {
    closeModal();
    alert(tr('Upload failed. Your local draft is still available. ', 'Не удалось перенести список. Черновик остался в браузере. ') + error.message);
    route();
  }
}

export async function resumeSignupDraft() {
  const raw = localStorage.getItem(pendingKey);
  if (!raw || !state.currentUser) return false;
  let pending;
  try { pending = JSON.parse(raw); } catch { return false; }
  const { id, visibility, email } = pending || {};
  if (email !== state.currentUser.email?.toLowerCase() || !isDraft(id)) return false;
  localStorage.removeItem(pendingKey);
  if (!hasDraft(id)) return false;
  await saveDraftToProfile(id, visibility);
  return true;
}

export function openAuthModal(mode = 'signin', visibility = 'private') {
  const draftId = state.activeListState?.list?.id;
  const guest = isDraft(draftId) && (window.location.hash === '#/draft/' + draftId || history.state?.draftId === draftId);
  const isSignUp = mode === 'signup';
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:18px;">${isSignUp ? t('authTitleSignUp') : t('authTitleSignIn')}</h2>
    ${guest ? `<p class="draft-note">${tr('Sign in to save your list and compare with a friend', 'Войдите, чтобы сохранить список и сравнить с другом')}</p>` : ''}
    <form id="authForm" style="display:flex; flex-direction:column; gap:14px;">
      ${
        isSignUp
          ? `<label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
               <span>${t('usernameLabel')}</span>
               <input type="text" name="username" required minlength="3" placeholder="zeroqe" style="${inputStyle}" />
             </label>`
          : ''
      }
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${t('emailLabel')}</span>
        <input type="email" name="email" required placeholder="you@example.com" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${t('passwordLabel')}</span>
        <input type="password" name="password" required minlength="6" placeholder="••••••" style="${inputStyle}" />
      </label>
      <div id="authError" style="color:#ff5c5c; font-size:14px;"></div>
      <button type="submit" class="btn-hud" style="justify-content:center; margin-top:4px;">
        ${isSignUp ? t('submitSignUp') : t('submitSignIn')}
      </button>
      <button type="button" id="switchAuthMode" style="background:none; border:none; color:#ccff00; cursor:pointer; font-size:14px; text-align:left; padding:4px 0;">
        ${isSignUp ? t('switchToSignIn') : t('switchToSignUp')}
      </button>
    </form>
  `);

  document.getElementById('switchAuthMode')?.addEventListener('click', () => {
    openAuthModal(isSignUp ? 'signin' : 'signup', visibility);
  });

  document.getElementById('authForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const errEl = document.getElementById('authError');
    try {
      if (isSignUp) {
        await signUpWithEmail(String(fd.get('email')), String(fd.get('password')), String(fd.get('username')));
      } else {
        await signInWithEmail(String(fd.get('email')), String(fd.get('password')));
      }
      state.currentUser = await getCurrentUser();
      await syncCurrentUserProfile();
      if (guest && !state.currentUser) {
        localStorage.setItem(pendingKey, JSON.stringify({
          id: draftId, visibility, email: String(fd.get('email')).trim().toLowerCase()
        }));
        errEl.textContent = tr('Confirm your email to finish saving.', 'Подтверди почту, чтобы завершить сохранение.');
        return;
      }
      closeModal();
      renderHeader();
      if (guest) {
        localStorage.removeItem(pendingKey);
        await saveDraftToProfile(draftId, visibility);
      } else if (!(await resumeSignupDraft())) route();
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });
}
