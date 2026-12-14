import html2canvas from 'html2canvas';
import { getLang, setLang, t } from './i18n.js';
import { searchMedia } from './mediaSearch.js';
import {
  supabase,
  getCurrentUser,
  signInWithEmail,
  signUpWithEmail,
  signOut,
  fetchPublicTierlists,
  createTierlist,
  deleteTierlist,
  fetchTierlistDetails,
  upsertTierItem,
  deleteTierItem,
  saveItemsOrder,
  toggleVote,
  addComment,
  deleteComment
} from './supabase.js';

const DEFAULT_TIERS = [
  { id: 'S', label: 'S', color: '#ccff00' },
  { id: 'A', label: 'A', color: '#00e5ff' },
  { id: 'B', label: 'B', color: '#ffab00' },
  { id: 'C', label: 'C', color: '#b388ff' },
  { id: 'D', label: 'D', color: '#ff5252' }
];

const EXTRA_TIER_COLORS = [
  '#ff4081',
  '#69f0ae',
  '#40c4ff',
  '#ffd740',
  '#ff6e40',
  '#e040fb',
  '#aeea00',
  '#90a4ae'
];

const CATEGORIES = ['ALL', 'Games', 'Movies', 'TV Series', 'Other'];

const appEl = document.getElementById('app');
const headerControlsEl = document.getElementById('headerControls');
const headerSubtitleEl = document.getElementById('headerSubtitle');
const modalEl = document.getElementById('reviewModal');
const modalContentEl = document.getElementById('modalContent');

let currentUser = null;
let currentProfile = null;
let activeListState = null; // { list, items, votes, comments, selectedGenre }
let draggedItemId = null;
let boardCardSize = localStorage.getItem('tl_card_size') || 'L';

const feedState = {
  category: 'ALL',
  search: '',
  sort: 'newest'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tr(enText, ruText) {
  return getLang() === 'ru' ? ruText : enText;
}

function isItemContain(item) {
  return String(item?.image_url || '').includes('#contain');
}

function getCleanImageUrl(url) {
  return String(url || '').replace(/#contain$/i, '').trim();
}

function applyImageFitTag(url, fit) {
  const clean = getCleanImageUrl(url);
  if (!clean) return null;
  return fit === 'contain' ? `${clean}#contain` : clean;
}

function getThumbImageUrl(url) {
  const clean = getCleanImageUrl(url);
  if (!clean) return '';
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

function formatCssBgVar(url) {
  if (!url) return '';
  const safe = String(url).replace(/["\\]/g, '\\$&');
  return `--bg-url: url("${safe}");`;
}

function getListTiers(list) {
  if (Array.isArray(list?.tiers) && list.tiers.length > 0) {
    return list.tiers;
  }
  return DEFAULT_TIERS.map((x) => ({ ...x }));
}

function getContrastTextColor(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '#07080b';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#07080b' : '#ffffff';
}

function formatCategory(cat) {
  if (cat === 'Games') return t('catGames');
  if (cat === 'Movies') return t('catMovies');
  if (cat === 'TV Series') return t('catSeries');
  if (cat === 'Other') return t('catOther');
  return cat;
}

function getListItemsCount(list) {
  const arr = list.tier_items || [];
  if (arr.length === 1 && typeof arr[0]?.count === 'number') return arr[0].count;
  return arr.length;
}

function openModal(html) {
  modalContentEl.innerHTML = html;
  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

async function syncCurrentUserProfile() {
  if (!currentUser) {
    currentProfile = null;
    return;
  }
  const { data } = await supabase
    .from('profiles')
    .select('id, username, display_name, bio')
    .eq('id', currentUser.id)
    .single();
  currentProfile = data || null;
}

/* ---------- HEADER ---------- */
function renderHeader() {
  if (headerSubtitleEl) headerSubtitleEl.textContent = t('subtitle');
  const lang = getLang();

  const username = currentProfile?.username || currentUser?.user_metadata?.username;
  const profileLabel = username ? `@${username}` : tr('Profile', 'Профиль');

  const authHtml = currentUser
    ? `${
        username
          ? `<a href="#/u/${encodeURIComponent(username)}" class="btn-hud" style="border-color:rgba(204,255,0,0.5); color:#ccff00;">${escapeHtml(profileLabel)}</a>`
          : `<button type="button" class="btn-hud" id="openMyProfileBtn" style="border-color:rgba(204,255,0,0.5); color:#ccff00;">${escapeHtml(profileLabel)}</button>`
      }
       <button type="button" class="btn-hud" id="signOutBtn">${t('signOutBtn')}</button>`
    : `<button type="button" class="btn-hud" id="openAuthBtn">${t('signInBtn')}</button>`;

  headerControlsEl.innerHTML = `
    <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
      <div class="size-switch">
        <button type="button" class="size-switch__btn ${lang === 'en' ? 'is-active' : ''}" data-set-lang="en">EN</button>
        <button type="button" class="size-switch__btn ${lang === 'ru' ? 'is-active' : ''}" data-set-lang="ru">RU</button>
      </div>
      ${authHtml}
    </div>
  `;

  headerControlsEl.querySelectorAll('[data-set-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.setLang);
      renderHeader();
      route();
    });
  });

  document.getElementById('openMyProfileBtn')?.addEventListener('click', () => {
    window.location.hash = '#/me';
  });
  document.getElementById('openAuthBtn')?.addEventListener('click', () => openAuthModal('signin'));
  document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    await signOut();
    currentUser = null;
    currentProfile = null;
    renderHeader();
    route();
  });
}

/* ---------- AUTH MODAL ---------- */
function openAuthModal(mode = 'signin') {
  const isSignUp = mode === 'signup';
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:18px;">${isSignUp ? t('authTitleSignUp') : t('authTitleSignIn')}</h2>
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
    openAuthModal(isSignUp ? 'signin' : 'signup');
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
      currentUser = await getCurrentUser();
      await syncCurrentUserProfile();
      closeModal();
      renderHeader();
      route();
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });
}

/* ---------- CREATE LIST MODAL ---------- */
function openCreateTierlistModal() {
  if (!currentUser) {
    openAuthModal('signin');
    return;
  }
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:18px;">${t('createModalTitle')}</h2>
    <form id="createListForm" style="display:flex; flex-direction:column; gap:14px;">
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${t('listTitleLabel')}</span>
        <input type="text" name="title" required maxlength="80" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${t('categoryLabel')}</span>
        <select name="category" style="${inputStyle}">
          <option value="Games">${t('catGames')}</option>
          <option value="Movies">${t('catMovies')}</option>
          <option value="TV Series">${t('catSeries')}</option>
          <option value="Other">${t('catOther')}</option>
        </select>
      </label>
      <label style="display:flex; align-items:center; gap:10px; font-size:14px; cursor:pointer; padding:4px 0;">
        <input type="checkbox" name="is_public" checked style="width:18px; height:18px; accent-color:#ccff00;" />
        <span>${tr('Public list (visible in community feed)', 'Публичный список (виден всем в общей ленте)')}</span>
      </label>
      <div id="createError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; gap:12px; margin-top:4px;">
        <button type="submit" class="btn-hud">${t('createSubmit')}</button>
        <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
      </div>
    </form>
  `);

  document.getElementById('createListForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const errEl = document.getElementById('createError');
    try {
      const created = await createTierlist({
        userId: currentUser.id,
        title: String(fd.get('title')),
        category: String(fd.get('category'))
      });

      const isPublic = fd.get('is_public') === 'on';
      if (!isPublic) {
        await supabase.from('tierlists').update({ is_public: false }).eq('id', created.id);
      }

      closeModal();
      window.location.hash = `#/list/${created.id}`;
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });
}

/* ---------- LIST SETTINGS MODAL ---------- */
function openListSettingsModal() {
  const { list } = activeListState;
  let draftTiers = getListTiers(list).map((tObj) => ({ ...tObj }));

  const inputStyle =
    'padding:10px 12px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${tr('Tier List Settings', 'Настройки тир-листа')}</h2>
    <form id="listSettingsForm" style="display:flex; flex-direction:column; gap:14px;">
      <div style="display:grid; grid-template-columns: 1fr 160px; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:13px;">
          <span>${t('listTitleLabel')}</span>
          <input type="text" name="title" required maxlength="80" value="${escapeHtml(list.title)}" style="${inputStyle}" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:13px;">
          <span>${t('categoryLabel')}</span>
          <select name="category" style="${inputStyle}">
            <option value="Games" ${list.category === 'Games' ? 'selected' : ''}>${t('catGames')}</option>
            <option value="Movies" ${list.category === 'Movies' ? 'selected' : ''}>${t('catMovies')}</option>
            <option value="TV Series" ${list.category === 'TV Series' ? 'selected' : ''}>${t('catSeries')}</option>
            <option value="Other" ${list.category === 'Other' ? 'selected' : ''}>${t('catOther')}</option>
          </select>
        </label>
      </div>

      <label style="display:flex; align-items:center; gap:10px; font-size:14px; cursor:pointer;">
        <input type="checkbox" name="is_public" ${list.is_public !== false ? 'checked' : ''} style="width:18px; height:18px; accent-color:#ccff00;" />
        <span>${tr('Public list (visible in community feed)', 'Публичный список (виден всем в общей ленте)')}</span>
      </label>

      <div style="border-top:1px solid rgba(255,255,255,0.1); padding-top:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <span style="font-size:13px; font-weight:700; color:#ccff00;">
            ${tr('Tier Rows (up to 10)', 'Ряды тиров (до 10 штук)')}
          </span>
          <button type="button" class="btn-hud" id="addTierRowBtn" style="min-height:34px; padding:4px 10px !important; font-size:12px !important;">
            + ${tr('Add Row', 'Добавить ряд')}
          </button>
        </div>
        <div id="tierRowsEditorList" style="display:flex; flex-direction:column; gap:8px; max-height:260px; overflow-y:auto; padding-right:4px;"></div>
      </div>

      <div id="listSettingsError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; gap:12px; margin-top:4px;">
        <button type="submit" class="btn-hud">${t('saveBtn')}</button>
        <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
      </div>
    </form>
  `);

  const rowsListEl = document.getElementById('tierRowsEditorList');
  const addRowBtn = document.getElementById('addTierRowBtn');

  const renderTierRowsEditor = () => {
    addRowBtn.disabled = draftTiers.length >= 10;
    rowsListEl.innerHTML = draftTiers
      .map(
        (row, idx) => `
        <div style="display:flex; align-items:center; gap:8px; background:rgba(255,255,255,0.03); padding:6px 8px; border-radius:8px; border:1px solid rgba(255,255,255,0.08);">
          <input type="color" data-row-color="${idx}" value="${escapeHtml(row.color)}" style="width:34px; height:34px; border:none; background:none; cursor:pointer; padding:0;" />
          <input type="text" data-row-label="${idx}" value="${escapeHtml(row.label)}" maxlength="24" required style="flex:1; padding:7px 10px; font-size:13px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.18); color:#fff;" />
          <button type="button" data-row-up="${idx}" ${idx === 0 ? 'disabled' : ''} style="background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff; border-radius:6px; width:30px; height:32px; cursor:pointer;">↑</button>
          <button type="button" data-row-down="${idx}" ${idx === draftTiers.length - 1 ? 'disabled' : ''} style="background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff; border-radius:6px; width:30px; height:32px; cursor:pointer;">↓</button>
          <button type="button" data-row-del="${idx}" ${draftTiers.length <= 1 ? 'disabled' : ''} style="background:none; border:1px solid rgba(255,92,92,0.4); color:#ff5c5c; border-radius:6px; width:30px; height:32px; cursor:pointer;">✕</button>
        </div>
      `
      )
      .join('');

    rowsListEl.querySelectorAll('[data-row-color]').forEach((inp) => {
      inp.addEventListener('input', () => {
        draftTiers[Number(inp.dataset.rowColor)].color = inp.value;
      });
    });

    rowsListEl.querySelectorAll('[data-row-label]').forEach((inp) => {
      inp.addEventListener('input', () => {
        draftTiers[Number(inp.dataset.rowLabel)].label = inp.value;
      });
    });

    rowsListEl.querySelectorAll('[data-row-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.rowUp);
        if (i <= 0) return;
        [draftTiers[i - 1], draftTiers[i]] = [draftTiers[i], draftTiers[i - 1]];
        renderTierRowsEditor();
      });
    });

    rowsListEl.querySelectorAll('[data-row-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.rowDown);
        if (i >= draftTiers.length - 1) return;
        [draftTiers[i], draftTiers[i + 1]] = [draftTiers[i + 1], draftTiers[i]];
        renderTierRowsEditor();
      });
    });

    rowsListEl.querySelectorAll('[data-row-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (draftTiers.length <= 1) return;
        const i = Number(btn.dataset.rowDel);
        draftTiers.splice(i, 1);
        renderTierRowsEditor();
      });
    });
  };

  addRowBtn?.addEventListener('click', () => {
    if (draftTiers.length >= 10) return;
    const nextColor = EXTRA_TIER_COLORS[draftTiers.length % EXTRA_TIER_COLORS.length];
    draftTiers.push({
      id: 'T_' + Math.random().toString(36).slice(2, 8).toUpperCase(),
      label: `Tier ${draftTiers.length + 1}`,
      color: nextColor
    });
    renderTierRowsEditor();
  });

  renderTierRowsEditor();

  document.getElementById('listSettingsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const title = String(fd.get('title')).trim();
    const category = String(fd.get('category'));
    const isPublic = fd.get('is_public') === 'on';

    const cleanedTiers = draftTiers.map((r) => ({
      id: r.id,
      label: String(r.label || '').trim() || r.id,
      color: r.color || '#ccff00'
    }));

    const validIds = new Set(cleanedTiers.map((r) => r.id));
    const orphanedItems = activeListState.items.filter(
      (it) => it.tier !== 'UNRANKED' && !validIds.has(it.tier)
    );

    if (orphanedItems.length) {
      await saveItemsOrder(
        orphanedItems.map((it, idx) => ({ id: it.id, tier: 'UNRANKED', position: idx + 1 }))
      );
    }

    const { error } = await supabase
      .from('tierlists')
      .update({ title, category, is_public: isPublic, tiers: cleanedTiers })
      .eq('id', list.id);

    if (error) {
      document.getElementById('listSettingsError').textContent = error.message;
      return;
    }

    closeModal();
    await loadAndRenderList(list.id);
  });
}

/* ---------- EDIT PROFILE MODAL ---------- */
function openEditProfileModal(profile) {
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:18px;">${tr('Edit Profile', 'Редактировать профиль')}</h2>
    <form id="editProfileForm" style="display:flex; flex-direction:column; gap:14px;">
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${tr('Display Name', 'Отображаемое имя')}</span>
        <input type="text" name="display_name" required maxlength="40" value="${escapeHtml(profile.display_name || profile.username)}" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${tr('Bio / About', 'О себе')}</span>
        <textarea name="bio" rows="3" maxlength="200" placeholder="${tr('Tell something about your taste in games & movies...', 'Пара слов о ваших вкусах в играх и кино...')}" style="${inputStyle}">${escapeHtml(profile.bio || '')}</textarea>
      </label>
      <div id="profileEditError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; gap:12px; margin-top:4px;">
        <button type="submit" class="btn-hud">${t('saveBtn')}</button>
        <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
      </div>
    </form>
  `);

  document.getElementById('editProfileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const displayName = String(fd.get('display_name')).trim();
    const bio = String(fd.get('bio') || '').trim();

    const { error } = await supabase
      .from('profiles')
      .update({ display_name: displayName, bio })
      .eq('id', profile.id);

    if (error) {
      document.getElementById('profileEditError').textContent = error.message;
      return;
    }

    await syncCurrentUserProfile();
    renderHeader();
    closeModal();
    renderUserProfileView(profile.username);
  });
}

/* ---------- РЕНДЕР КАРТОЧЕК СПИСКОВ С ПРЕВЬЮ ПОСТЕРОВ ---------- */
function buildTierlistCardsHtml(lists) {
  return lists
    .map((list, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const username = list.profiles?.username || 'user';
      const author = list.profiles?.display_name || username;
      const count = getListItemsCount(list);
      const score = (list.tierlist_votes || []).reduce((acc, v) => acc + v.vote, 0);
      const scoreBadge = score !== 0 ? ` • ${score > 0 ? '+' + score : score} ★` : '';

      const listTiers = getListTiers(list);
      const weightMap = Object.fromEntries(listTiers.map((r, i) => [r.id, i]));

      const sortedThumbs = [...(list.tier_items || [])]
        .filter((i) => i.image_url)
        .sort((a, b) => (weightMap[a.tier] ?? 99) - (weightMap[b.tier] ?? 99) || (a.position ?? 0) - (b.position ?? 0))
        .slice(0, 4);

      const thumbsHtml = sortedThumbs.length
        ? `<div class="hud-card__thumbs">
             ${[0, 1, 2, 3]
               .map((slot) =>
                 sortedThumbs[slot]
                   ? `<div class="hud-card__thumb"><img src="${escapeHtml(getThumbImageUrl(sortedThumbs[slot].image_url))}" alt="" loading="lazy" /></div>`
                   : `<div class="hud-card__thumb hud-card__thumb--empty">•</div>`
               )
               .join('')}
           </div>`
        : '';

      const privateTag =
        list.is_public === false
          ? `<span class="hud-card__badge-private">🔒 ${tr('Private', 'Приватный')}</span>`
          : '';

      return `
        <div class="hud-card" data-open-list="${list.id}" style="cursor:pointer;">
          <div>
            <div class="hud-card__top">
              <span class="hud-card__num">#${num}</span>
              <div style="display:flex; align-items:center; gap:6px;">
                ${privateTag}
                <span class="hud-card__meta">${escapeHtml(formatCategory(list.category))}</span>
              </div>
            </div>
            <h2 class="hud-card__title">${escapeHtml(list.title)}</h2>
            ${thumbsHtml}
          </div>
          <div class="hud-card__footer">
            <span>
              ${t('byAuthor')}
              <a href="#/u/${encodeURIComponent(username)}" data-author-link style="color:#ccff00; text-decoration:none;">${escapeHtml(author)}</a>
              • ${count} ${t('itemsCount')}${scoreBadge}
            </span>
            <span class="hud-card__arrow">→</span>
          </div>
        </div>
      `;
    })
    .join('');
}

function bindCardNavigation(container) {
  container.querySelectorAll('[data-open-list]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-author-link]')) return;
      window.location.hash = `#/list/${card.dataset.openList}`;
    });
  });
}

/* ---------- FEED VIEW (#/) ---------- */
async function renderFeedView() {
  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <h1 class="section-head__title">${t('feedTitle')}</h1>
        <span class="section-head__tag">${t('feedTag')}</span>
      </div>
      <div class="section-head__actions">
        <button type="button" class="btn-hud" id="createTierlistBtn">${t('createBtn')}</button>
      </div>
    </div>

    <div class="filter-bar" style="margin-bottom:20px;">
      <div class="filter-bar__genres" id="feedCategoryTabs">
        ${CATEGORIES.map((cat) => {
          const label = cat === 'ALL' ? tr('All', 'Все') : formatCategory(cat);
          return `<button type="button" class="genre-chip ${feedState.category === cat ? 'is-active' : ''}" data-feed-cat="${cat}">${escapeHtml(label)}</button>`;
        }).join('')}
      </div>
      <div class="filter-bar__controls" style="flex-wrap:wrap;">
        <input
          type="search"
          id="feedSearchInput"
          class="feed-search"
          value="${escapeHtml(feedState.search)}"
          placeholder="${tr('Search by title or author...', 'Поиск по названию или автору...')}"
        />
        <select id="feedSortSelect" class="sort-control__select">
          <option value="newest" ${feedState.sort === 'newest' ? 'selected' : ''}>${tr('Newest', 'Сначала новые')}</option>
          <option value="top" ${feedState.sort === 'top' ? 'selected' : ''}>${tr('Top Voted', 'По рейтингу')}</option>
          <option value="items" ${feedState.sort === 'items' ? 'selected' : ''}>${tr('Most Items', 'По кол-ву карточек')}</option>
        </select>
      </div>
    </div>

    <div id="feedBody" class="state-box">${t('loading')}</div>
  `;

  document.getElementById('createTierlistBtn')?.addEventListener('click', openCreateTierlistModal);

  try {
    const allLists = await fetchPublicTierlists();

    const applyFeedFilters = () => {
      const bodyEl = document.getElementById('feedBody');
      if (!bodyEl) return;

      const q = feedState.search.trim().toLowerCase();
      let filtered = allLists.filter((list) => {
        if (feedState.category !== 'ALL' && list.category !== feedState.category) return false;
        if (!q) return true;
        const title = (list.title || '').toLowerCase();
        const author = (list.profiles?.display_name || list.profiles?.username || '').toLowerCase();
        return title.includes(q) || author.includes(q);
      });

      if (feedState.sort === 'top') {
        filtered = [...filtered].sort((a, b) => {
          const sa = (a.tierlist_votes || []).reduce((acc, v) => acc + v.vote, 0);
          const sb = (b.tierlist_votes || []).reduce((acc, v) => acc + v.vote, 0);
          return sb - sa;
        });
      } else if (feedState.sort === 'items') {
        filtered = [...filtered].sort((a, b) => getListItemsCount(b) - getListItemsCount(a));
      }

      if (!filtered.length) {
        bodyEl.className = 'state-box';
        bodyEl.innerHTML = allLists.length
          ? tr('No tier lists match your filters.', 'По вашему запросу ничего не найдено.')
          : t('emptyFeed');
        return;
      }

      bodyEl.className = 'hud-grid';
      bodyEl.innerHTML = buildTierlistCardsHtml(filtered);
      bindCardNavigation(bodyEl);
    };

    document.querySelectorAll('[data-feed-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        feedState.category = btn.dataset.feedCat;
        document.querySelectorAll('[data-feed-cat]').forEach((b) =>
          b.classList.toggle('is-active', b.dataset.feedCat === feedState.category)
        );
        applyFeedFilters();
      });
    });

    document.getElementById('feedSearchInput')?.addEventListener('input', (e) => {
      feedState.search = e.target.value;
      applyFeedFilters();
    });

    document.getElementById('feedSortSelect')?.addEventListener('change', (e) => {
      feedState.sort = e.target.value;
      applyFeedFilters();
    });

    applyFeedFilters();
  } catch (err) {
    const bodyEl = document.getElementById('feedBody');
    if (bodyEl) bodyEl.textContent = err.message;
  }
}

/* ---------- PUBLIC USER PROFILE VIEW (#/u/:username или #/me) ---------- */
async function renderUserProfileView(usernameOrSelf) {
  appEl.innerHTML = `<div class="state-box">${t('loading')}</div>`;

  try {
    let query = supabase
      .from('profiles')
      .select('id, username, display_name, bio, created_at');

    if (usernameOrSelf === '__me__' && currentUser) {
      query = query.eq('id', currentUser.id);
    } else {
      query = query.eq('username', usernameOrSelf);
    }

    const { data: profile, error: profErr } = await query.single();

    if (profErr || !profile) {
      appEl.innerHTML = `
        <div class="section-head">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        </div>
        <div class="state-box">${tr('User not found.', 'Пользователь не найден.')}</div>
      `;
      return;
    }

    const isOwnProfile = Boolean(currentUser && currentUser.id === profile.id);

    let listsQuery = supabase
      .from('tierlists')
      .select(`
        id, title, category, is_public, tiers, created_at,
        profiles:user_id ( username, display_name ),
        tier_items ( image_url, tier, position ),
        tierlist_votes ( vote )
      `)
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false });

    if (!isOwnProfile) {
      listsQuery = listsQuery.eq('is_public', true);
    }

    const { data: lists, error: listErr } = await listsQuery;
    if (listErr) throw listErr;

    const totalItems = (lists || []).reduce((acc, l) => acc + getListItemsCount(l), 0);
    const totalScore = (lists || []).reduce(
      (acc, l) => acc + (l.tierlist_votes || []).reduce((s, v) => s + v.vote, 0),
      0
    );

    appEl.innerHTML = `
      <div class="section-head">
        <div class="section-head__left">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
          <div>
            <h1 class="section-head__title">${escapeHtml(profile.display_name || profile.username)}</h1>
            <span class="section-head__tag">
              @${escapeHtml(profile.username)} • ${(lists || []).length} ${tr('lists', 'списков')} • ${totalItems} ${t('itemsCount')} • ${totalScore >= 0 ? '+' + totalScore : totalScore} ★
            </span>
            ${profile.bio ? `<p style="margin:6px 0 0; font-size:14px; color:#a1a1aa; max-width:600px;">${escapeHtml(profile.bio)}</p>` : ''}
          </div>
        </div>
        ${
          isOwnProfile
            ? `<div class="section-head__actions" style="display:flex; gap:10px; flex-wrap:wrap;">
                 <button type="button" class="btn-hud" id="editProfileBtn">✎ ${tr('Edit Profile', 'Редактировать профиль')}</button>
                 <button type="button" class="btn-hud" id="createFromProfileBtn">${t('createBtn')}</button>
               </div>`
            : ''
        }
      </div>
      <div id="profileListsGrid"></div>
    `;

    document.getElementById('editProfileBtn')?.addEventListener('click', () => openEditProfileModal(profile));
    document.getElementById('createFromProfileBtn')?.addEventListener('click', openCreateTierlistModal);

    const gridEl = document.getElementById('profileListsGrid');
    if (!(lists || []).length) {
      gridEl.className = 'state-box';
      gridEl.textContent = tr('This user has not published any tier lists yet.', 'У этого автора пока нет тир-листов.');
    } else {
      gridEl.className = 'hud-grid';
      gridEl.innerHTML = buildTierlistCardsHtml(lists);
      bindCardNavigation(gridEl);
    }
  } catch (err) {
    appEl.innerHTML = `<div class="state-box">${escapeHtml(err.message)}</div>`;
  }
}

/* ---------- БЫСТРОЕ МАССОВОЕ НАКИДЫВАНИЕ В ПУЛ (QUICK BATCH ADD) ---------- */
function openQuickBatchModal() {
  const { list, items } = activeListState;
  const defaultSearchSource = ['Games', 'Movies', 'TV Series'].includes(list.category)
    ? list.category
    : 'Games';

  let addedCounter = 0;

  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">⚡ ${tr('Quick Add to Unranked Pool', 'Быстро накидать в пул')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 14px;">
      ${tr('Click results to add them straight to the bottom Unranked pool without closing this window.', 'Кликай по результатам поиска — они сразу улетят в нижний пул, откуда их удобно раскидать по рядам.')}
    </p>

    <div style="display:flex; gap:8px; margin-bottom:12px;">
      <select id="batchSource" style="padding:10px 12px; font-size:14px; font-weight:600; border-radius:8px; background:#12141c; border:1px solid rgba(204,255,0,0.4); color:#ccff00;">
        <option value="Games" ${defaultSearchSource === 'Games' ? 'selected' : ''}>${t('catGames')}</option>
        <option value="Movies" ${defaultSearchSource === 'Movies' ? 'selected' : ''}>${t('catMovies')}</option>
        <option value="TV Series" ${defaultSearchSource === 'TV Series' ? 'selected' : ''}>${t('catSeries')}</option>
      </select>
      <input type="text" id="batchQuery" placeholder="${tr('Search game, movie or series...', 'Поиск игры, фильма или сериала...')}" style="flex:1; padding:10px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;" />
      <button type="button" class="btn-hud" id="batchSearchBtn">${tr('Search', 'Найти')}</button>
    </div>

    <div id="batchStatus" style="font-size:13px; color:#ccff00; min-height:20px; margin-bottom:10px;"></div>
    <div id="batchResults" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; max-height:360px; overflow-y:auto;"></div>
  `);

  const qInput = document.getElementById('batchQuery');
  const srcSelect = document.getElementById('batchSource');
  const resultsEl = document.getElementById('batchResults');
  const statusEl = document.getElementById('batchStatus');

  qInput?.focus();

  const runBatchSearch = async () => {
    const q = qInput?.value || '';
    if (q.trim().length < 2) return;
    resultsEl.innerHTML = `<div style="grid-column:1/-1; font-size:13px; opacity:0.7;">${t('loading')}</div>`;
    const found = await searchMedia(q, srcSelect?.value || defaultSearchSource);

    if (!found.length) {
      resultsEl.innerHTML = `<div style="grid-column:1/-1; font-size:13px; opacity:0.7;">${tr('Nothing found', 'Ничего не найдено')}</div>`;
      return;
    }

    resultsEl.innerHTML = found
      .map(
        (item, idx) => `
        <button type="button" data-batch-pick="${idx}" style="display:flex; flex-direction:column; gap:6px; padding:8px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.16); color:#fff; cursor:pointer; text-align:left; transition:border-color 0.15s;">
          <img src="${escapeHtml(item.image_url)}" alt="" style="width:100%; aspect-ratio:2/3; object-fit:cover; border-radius:5px;" onerror="if(this.dataset.fb && this.src!==this.dataset.fb){this.src=this.dataset.fb;}else{this.style.display='none';}" data-fb="${escapeHtml(item.fallback_url || '')}" />
          <span style="font-size:12px; font-weight:700; line-height:1.25;">
            ${escapeHtml(item.title)} ${item.year ? `(${item.year})` : ''}
          </span>
        </button>
      `
      )
      .join('');

    resultsEl.querySelectorAll('[data-batch-pick]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const picked = found[Number(btn.dataset.batchPick)];
        if (!picked) return;

        btn.disabled = true;
        btn.style.opacity = '0.5';

        const imgEl = btn.querySelector('img');
        const finalImg = imgEl?.src || picked.image_url || null;
        const genres = String(picked.genres || '')
          .split(',')
          .map((g) => g.trim())
          .filter(Boolean);

        const unrankedCount = items.filter((i) => i.tier === 'UNRANKED').length + addedCounter;

        try {
          await upsertTierItem({
            tierlist_id: list.id,
            tier: 'UNRANKED',
            title: picked.title,
            image_url: finalImg,
            genres,
            position: unrankedCount + 1
          });
          addedCounter += 1;
          btn.style.borderColor = '#ccff00';
          statusEl.textContent = `✓ ${tr('Added to pool:', 'Добавлено в пул:')} ${picked.title} (${tr('total:', 'всего:')} ${addedCounter})`;
          const fresh = await fetchTierlistDetails(list.id);
          activeListState.items = fresh.items;
          renderListBoard();
        } catch (err) {
          btn.disabled = false;
          btn.style.opacity = '1';
          statusEl.textContent = err.message;
        }
      });
    });
  };

  document.getElementById('batchSearchBtn')?.addEventListener('click', runBatchSearch);
  qInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runBatchSearch();
    }
  });
}

/* ---------- ADD / EDIT SINGLE ITEM MODAL ---------- */
function openItemEditorModal(existingItem = null) {
  const { list, items } = activeListState;
  const listTiers = getListTiers(list);
  const defaultSearchSource = ['Games', 'Movies', 'TV Series'].includes(list.category)
    ? list.category
    : 'Games';

  const inputStyle =
    'padding:12px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  const tierOptions = [
    ...listTiers.map((r) => ({ id: r.id, label: r.label })),
    { id: 'UNRANKED', label: tr('Unranked Pool', 'Пул (без ряда)') }
  ];

  const containChecked = isItemContain(existingItem);

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${existingItem ? t('itemModalEdit') : t('itemModalAdd')}</h2>

    <div style="margin-bottom:16px; padding:12px; border-radius:10px; background:rgba(204,255,0,0.06); border:1px solid rgba(204,255,0,0.3);">
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
        <span style="font-size:13px; color:#ccff00; font-weight:700;">
          ⚡ ${tr('Auto-Fill Cover & Genres', 'Автопоиск обложки и жанров')}
        </span>
        <select id="mediaSearchSource" style="padding:6px 10px; font-size:13px; font-weight:600; border-radius:6px; background:#12141c; border:1px solid rgba(204,255,0,0.4); color:#ccff00;">
          <option value="Games" ${defaultSearchSource === 'Games' ? 'selected' : ''}>${t('catGames')}</option>
          <option value="Movies" ${defaultSearchSource === 'Movies' ? 'selected' : ''}>${t('catMovies')}</option>
          <option value="TV Series" ${defaultSearchSource === 'TV Series' ? 'selected' : ''}>${t('catSeries')}</option>
        </select>
      </div>
      <div style="display:flex; gap:10px;">
        <input type="text" id="mediaSearchInput" value="${escapeHtml(existingItem?.title || '')}" placeholder="${tr('Type title (game, movie, series)...', 'Введите название игры, фильма или сериала...')}" style="${inputStyle}" />
        <button type="button" class="btn-hud" id="mediaSearchBtn" style="flex-shrink:0;">${tr('Search', 'Найти')}</button>
      </div>
      <div id="mediaSearchResults" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; margin-top:10px;"></div>
    </div>

    <form id="itemEditorForm" style="display:flex; flex-direction:column; gap:12px;">
      <div style="display:grid; grid-template-columns: 1fr 150px; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemTitleLabel')}</span>
          <input type="text" name="title" required value="${escapeHtml(existingItem?.title || '')}" style="${inputStyle}" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemTierLabel')}</span>
          <select name="tier" style="${inputStyle}">
            ${tierOptions
              .map(
                (opt) =>
                  `<option value="${escapeHtml(opt.id)}" ${(existingItem?.tier || listTiers[0]?.id || 'S') === opt.id ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
              )
              .join('')}
          </select>
        </label>
      </div>
      <div style="display:grid; grid-template-columns: 1fr 190px; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemImageLabel')}</span>
          <input type="url" name="image_url" placeholder="https://..." value="${escapeHtml(getCleanImageUrl(existingItem?.image_url || ''))}" style="${inputStyle}" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${tr('Image Fit', 'Обрезка фото')}</span>
          <select name="image_fit" style="${inputStyle}">
            <option value="cover" ${!containChecked ? 'selected' : ''}>${tr('Fill (crop)', 'Обрезать (2:3)')}</option>
            <option value="contain" ${containChecked ? 'selected' : ''}>${tr('Full (no crop)', 'Не обрезать')}</option>
          </select>
        </label>
      </div>
      <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
        <span>${t('itemGenresLabel')}</span>
        <input type="text" name="genres" placeholder="RPG, Action, Open World" value="${escapeHtml((existingItem?.genres || []).join(', '))}" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
        <span>${t('itemReasonLabel')}</span>
        <textarea name="reason" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.reason || '')}</textarea>
      </label>
      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemProsLabel')}</span>
          <textarea name="pros" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.pros || '')}</textarea>
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemConsLabel')}</span>
          <textarea name="cons" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.cons || '')}</textarea>
        </label>
      </div>
      <div id="itemFormError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:6px; gap:10px;">
        <div style="display:flex; gap:10px;">
          <button type="submit" class="btn-hud">${t('saveBtn')}</button>
          <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
        </div>
        ${
          existingItem
            ? `<button type="button" class="btn-hud" id="deleteItemBtn" style="border-color:#ff5c5c; color:#ff5c5c;">${t('deleteItemBtn')}</button>`
            : ''
        }
      </div>
    </form>
  `);

  const searchInput = document.getElementById('mediaSearchInput');
  const searchSource = document.getElementById('mediaSearchSource');
  const searchBtn = document.getElementById('mediaSearchBtn');
  const resultsBox = document.getElementById('mediaSearchResults');
  const formEl = document.getElementById('itemEditorForm');

  const runSearch = async () => {
    const q = searchInput?.value || '';
    if (q.trim().length < 2) return;
    resultsBox.innerHTML = `<div style="grid-column:1/-1; font-size:13px; opacity:0.7;">${t('loading')}</div>`;
    const source = searchSource?.value || defaultSearchSource;
    const found = await searchMedia(q, source);

    if (!found.length) {
      resultsBox.innerHTML = `<div style="grid-column:1/-1; font-size:13px; opacity:0.7;">${tr('Nothing found', 'Ничего не найдено')}</div>`;
      return;
    }

    resultsBox.innerHTML = found
      .map(
        (item, idx) => `
        <button type="button" data-pick-idx="${idx}" style="display:flex; align-items:center; gap:8px; padding:8px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.16); color:#fff; cursor:pointer; text-align:left;">
          <img src="${escapeHtml(item.image_url)}" alt="" style="width:38px; height:54px; object-fit:cover; border-radius:4px; flex-shrink:0;" onerror="if(this.dataset.fb && this.src!==this.dataset.fb){this.src=this.dataset.fb;}else{this.style.display='none';}" data-fb="${escapeHtml(item.fallback_url || '')}" />
          <span style="font-size:12px; font-weight:600; line-height:1.25; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;">
            ${escapeHtml(item.title)} ${item.year ? `(${item.year})` : ''}
          </span>
        </button>
      `
      )
      .join('');

    resultsBox.querySelectorAll('[data-pick-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const picked = found[Number(btn.dataset.pickIdx)];
        if (!picked) return;
        const imgEl = btn.querySelector('img');
        formEl.elements.title.value = picked.title;
        formEl.elements.image_url.value = getCleanImageUrl(imgEl?.src || picked.image_url);
        if (picked.genres) formEl.elements.genres.value = picked.genres;
      });
    });
  };

  searchBtn?.addEventListener('click', runSearch);
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });

  document.getElementById('deleteItemBtn')?.addEventListener('click', async () => {
    await deleteTierItem(existingItem.id);
    closeModal();
    await loadAndRenderList(list.id);
  });

  formEl?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const tier = String(fd.get('tier'));
    const imageFit = String(fd.get('image_fit') || 'cover');
    const genres = String(fd.get('genres') || '')
      .split(',')
      .map((g) => g.trim())
      .filter(Boolean);

    const tierCount = items.filter((i) => i.tier === tier).length;

    try {
      await upsertTierItem({
        id: existingItem?.id,
        tierlist_id: list.id,
        tier,
        title: String(fd.get('title')).trim(),
        image_url: applyImageFitTag(String(fd.get('image_url') || ''), imageFit),
        genres,
        reason: String(fd.get('reason') || '').trim() || null,
        pros: String(fd.get('pros') || '').trim() || null,
        cons: String(fd.get('cons') || '').trim() || null,
        position: existingItem ? existingItem.position : tierCount + 1
      });
      closeModal();
      await loadAndRenderList(list.id);
    } catch (err) {
      document.getElementById('itemFormError').textContent = err.message;
    }
  });
}

/* ---------- VIEW ITEM DETAILS MODAL ---------- */
function openItemViewModal(item, isOwner) {
  const listTiers = getListTiers(activeListState?.list);
  const tierObj = listTiers.find((r) => r.id === item.tier);
  const badgeLabel = tierObj ? tierObj.label : item.tier === 'UNRANKED' ? tr('UNRANKED', 'В ПУЛЕ') : item.tier;
  const badgeBg = tierObj ? tierObj.color : '#8e929f';
  const badgeFg = getContrastTextColor(badgeBg);

  const contain = isItemContain(item);
  const cleanUrl = getCleanImageUrl(item.image_url);
  const bgStyle = contain && cleanUrl ? `style='${formatCssBgVar(cleanUrl)}'` : '';

  const poster = cleanUrl
    ? `<div class="modal__poster-box ${contain ? 'is-landscape' : ''}" ${bgStyle}>
         <img src="${escapeHtml(cleanUrl)}" alt="${escapeHtml(item.title)}" class="modal__poster" />
       </div>`
    : '';

  const genresHtml = (item.genres || []).length
    ? `<div class="modal__genres">
         ${item.genres.map((g) => `<span class="modal__genre-tag">${escapeHtml(g)}</span>`).join('')}
       </div>`
    : '';

  const blocks = [];
  if (item.reason) {
    blocks.push(`
      <div class="modal__block">
        <span class="modal__block-label">REASON</span>
        <p class="modal__block-text">${escapeHtml(item.reason)}</p>
      </div>
    `);
  }
  if (item.pros) {
    blocks.push(`
      <div class="modal__block modal__block--pros">
        <span class="modal__block-label modal__block-label--pros">${t('prosTitle')}</span>
        <p class="modal__block-text">${escapeHtml(item.pros)}</p>
      </div>
    `);
  }
  if (item.cons) {
    blocks.push(`
      <div class="modal__block modal__block--cons">
        <span class="modal__block-label modal__block-label--cons">${t('consTitle')}</span>
        <p class="modal__block-text">${escapeHtml(item.cons)}</p>
      </div>
    `);
  }

  openModal(`
    <div class="modal__header">
      ${poster}
      <div class="modal__meta">
        <div class="modal__tier-badge" style="background:${escapeHtml(badgeBg)}; color:${badgeFg};">${escapeHtml(badgeLabel)}</div>
        <h2 class="modal__title" style="margin-bottom:10px;">${escapeHtml(item.title)}</h2>
        ${genresHtml}
        ${
          isOwner
            ? `<div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom:12px;">
                 <button type="button" class="btn-hud" id="editFromViewBtn">✎ ${t('editItemBtn')}</button>
                 ${
                   cleanUrl
                     ? `<button type="button" class="btn-hud" id="toggleFitViewBtn">
                          ${contain ? `⛶ ${tr('Crop to Fill', 'Обрезать (заполнить)')}` : `⤢ ${tr('Fit Full Image', 'Не обрезать (целиком)')}`}
                        </button>`
                     : ''
                 }
               </div>`
            : ''
        }
        <div class="modal__blocks">
          ${blocks.length ? blocks.join('') : `<p style="opacity:0.65;">${t('noDetails')}</p>`}
        </div>
      </div>
    </div>
  `);

  document.getElementById('editFromViewBtn')?.addEventListener('click', () => {
    openItemEditorModal(item);
  });

  document.getElementById('toggleFitViewBtn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    const nowContain = !isItemContain(item);
    const nextUrl = applyImageFitTag(item.image_url, nowContain ? 'contain' : 'cover');
    item.image_url = nextUrl;

    const modalBox = modalContentEl.querySelector('.modal__poster-box');
    if (modalBox) {
      modalBox.classList.toggle('is-landscape', nowContain);
      if (nowContain) {
        modalBox.style.setProperty('--bg-url', `url("${cleanUrl}")`);
      } else {
        modalBox.style.removeProperty('--bg-url');
      }
    }

    const boardCard = appEl.querySelector(`.tier-item[data-item-id="${item.id}"]`);
    if (boardCard) {
      boardCard.classList.toggle('is-landscape', nowContain);
      if (nowContain) {
        boardCard.style.setProperty('--bg-url', `url("${getThumbImageUrl(nextUrl)}")`);
      } else {
        boardCard.style.removeProperty('--bg-url');
      }
    }

    btn.textContent = nowContain
      ? `⛶ ${tr('Crop to Fill', 'Обрезать (заполнить)')}`
      : `⤢ ${tr('Fit Full Image', 'Не обрезать (целиком)')}`;

    upsertTierItem({
      id: item.id,
      tierlist_id: item.tierlist_id,
      tier: item.tier,
      title: item.title,
      image_url: nextUrl,
      genres: item.genres || [],
      reason: item.reason || null,
      pros: item.pros || null,
      cons: item.cons || null,
      position: item.position
    }).catch((err) => console.error(err));
  });
}

/* ---------- КЛОНИРОВАНИЕ (FORK) ТИР-ЛИСТА ---------- */
async function cloneCurrentTierlist() {
  if (!currentUser) {
    openAuthModal('signin');
    return;
  }
  const { list, items } = activeListState;
  const cloneBtn = document.getElementById('cloneListBtn');
  if (cloneBtn) {
    cloneBtn.disabled = true;
    cloneBtn.textContent = tr('Copying...', 'Копируем...');
  }

  try {
    const newList = await createTierlist({
      userId: currentUser.id,
      title: `${list.title} (${tr('Copy', 'Копия')})`,
      category: list.category
    });

    await supabase
      .from('tierlists')
      .update({ tiers: getListTiers(list) })
      .eq('id', newList.id);

    if (items.length) {
      const clonedItems = items.map((item) => ({
        tierlist_id: newList.id,
        tier: item.tier,
        title: item.title,
        image_url: item.image_url,
        genres: item.genres || [],
        reason: item.reason,
        pros: item.pros,
        cons: item.cons,
        position: item.position
      }));

      const { error } = await supabase.from('tier_items').insert(clonedItems);
      if (error) throw error;
    }

    window.location.hash = `#/list/${newList.id}`;
  } catch (err) {
    alert(err.message);
    if (cloneBtn) {
      cloneBtn.disabled = false;
      cloneBtn.textContent = `⧉ ${tr('Copy List', 'Копировать себе')}`;
    }
  }
}

/* ---------- ЭКСПОРТ ТИР-ЛИСТА В PNG ---------- */
async function exportBoardToPng() {
  const boardEl = document.querySelector('.tier-board');
  const exportBtn = document.getElementById('exportPngBtn');
  if (!boardEl || !exportBtn) return;

  const originalText = exportBtn.textContent;
  exportBtn.disabled = true;
  exportBtn.textContent = tr('Rendering...', 'Рендерим...');

  const imgs = Array.from(boardEl.querySelectorAll('img.tier-item__img'));
  const originalSrcs = imgs.map((img) => img.src);

  try {
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            const cleanUrl = img.src.replace(/^https?:\/\//, '').split('#')[0];
            const proxiedUrl = `https://wsrv.nl/?url=${encodeURIComponent(cleanUrl)}`;
            img.crossOrigin = 'anonymous';
            img.onload = resolve;
            img.onerror = resolve;
            img.src = proxiedUrl;
          })
      )
    );

    const canvas = await html2canvas(boardEl, {
      backgroundColor: '#07080b',
      useCORS: true,
      scale: 2
    });

    const link = document.createElement('a');
    const safeSlug = (activeListState.list.title || 'tierlist')
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, '-')
      .replace(/^-|-$/g, '');
    link.download = `${safeSlug || 'tierlist'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch (err) {
    alert(err.message);
  } finally {
    imgs.forEach((img, idx) => {
      img.removeAttribute('crossorigin');
      img.src = originalSrcs[idx];
    });
    exportBtn.disabled = false;
    exportBtn.textContent = originalText;
  }
}

/* ---------- SINGLE TIER LIST VIEW (#/list/:id) ---------- */
async function loadAndRenderList(id) {
  appEl.innerHTML = `<div class="state-box">${t('loading')}</div>`;
  try {
    const data = await fetchTierlistDetails(id);
    activeListState = {
      ...data,
      selectedGenre: activeListState?.list?.id === id ? activeListState.selectedGenre : 'ALL'
    };
    renderListBoard();
  } catch (err) {
    appEl.innerHTML = `<div class="state-box">${escapeHtml(err.message)}</div>`;
  }
}

function renderCardHtml(item, isOwner) {
  const rawUrl = String(item.image_url || '');
  const cleanUrl = getCleanImageUrl(rawUrl);
  const thumbUrl = getThumbImageUrl(rawUrl);
  const contain = isItemContain(item);
  const safeTitle = escapeHtml(item.title);
  const bgStyle = contain && thumbUrl ? `style='${formatCssBgVar(thumbUrl)}'` : '';

  const media = cleanUrl
    ? `<img
         class="tier-item__img"
         src="${escapeHtml(thumbUrl)}"
         data-orig="${escapeHtml(cleanUrl)}"
         alt="${safeTitle}"
         loading="lazy"
         decoding="async"
         onerror="if(this.dataset.orig && this.src!==this.dataset.orig){this.src=this.dataset.orig;return;}this.outerHTML='<div class=\\'tier-item__fallback\\'>${safeTitle.replace(/'/g, '&#39;')}</div>';"
       />`
    : `<div class="tier-item__fallback">${safeTitle}</div>`;
  return `
    <div class="tier-item ${contain ? 'is-landscape' : ''}" data-item-id="${item.id}" draggable="${isOwner ? 'true' : 'false'}" ${bgStyle}>
      ${media}
      <div class="tier-item__hint">${safeTitle}</div>
    </div>
  `;
}

function renderListBoard() {
  const { list, items, votes, comments, selectedGenre } = activeListState;
  const isOwner = Boolean(currentUser && currentUser.id === list.user_id);
  const username = list.profiles?.username || 'user';
  const author = list.profiles?.display_name || username;
  const listTiers = getListTiers(list);

  const allGenres = [...new Set(items.flatMap((i) => i.genres || []))];
  const filteredItems =
    selectedGenre === 'ALL'
      ? items
      : items.filter((i) => (i.genres || []).includes(selectedGenre));

  const upVotes = votes.filter((v) => v.vote === 1).length;
  const downVotes = votes.filter((v) => v.vote === -1).length;
  const myVote = currentUser ? votes.find((v) => v.user_id === currentUser.id)?.vote || 0 : 0;

  const boardSizeClass =
    boardCardSize === 'M' ? 'tier-board--md' : boardCardSize === 'XL' ? 'tier-board--xl' : '';
  const poolSizeClass =
    boardCardSize === 'M' ? 'unranked-pool--md' : boardCardSize === 'XL' ? 'unranked-pool--xl' : '';

  const genresBar = allGenres.length
    ? `<div class="filter-bar">
         <div class="filter-bar__genres">
           <button type="button" class="genre-chip ${selectedGenre === 'ALL' ? 'is-active' : ''}" data-genre="ALL">${t('allGenres')} (${items.length})</button>
           ${allGenres
             .map(
               (g) =>
                 `<button type="button" class="genre-chip ${selectedGenre === g ? 'is-active' : ''}" data-genre="${escapeHtml(g)}">${escapeHtml(g)}</button>`
             )
             .join('')}
         </div>
       </div>`
    : '';

  const rowsHtml = listTiers
    .map((tierObj) => {
      const tierItems = filteredItems.filter((i) => i.tier === tierObj.id);
      const cardsHtml = tierItems.length
        ? tierItems.map((item) => renderCardHtml(item, isOwner)).join('')
        : `<div class="tier-row__empty">${t('emptyTier')}</div>`;

      const textColor = getContrastTextColor(tierObj.color);

      return `
        <div class="tier-row" data-tier="${escapeHtml(tierObj.id)}">
          <div class="tier-row__label" style="background:${escapeHtml(tierObj.color)}; color:${textColor};">
            <span>${escapeHtml(tierObj.label)}</span>
            <span class="tier-row__count">${tierItems.length}</span>
          </div>
          <div class="tier-row__items" data-tier-dropzone="${escapeHtml(tierObj.id)}">${cardsHtml}</div>
        </div>
      `;
    })
    .join('');

  const unrankedItems = filteredItems.filter((i) => i.tier === 'UNRANKED');
  const showUnrankedPool = isOwner || unrankedItems.length > 0;
  const unrankedHtml = showUnrankedPool
    ? `<div class="unranked-pool ${poolSizeClass}">
         <div class="unranked-pool__head">
           <span class="unranked-pool__title">
             ${tr('Unranked Pool', 'Нераспределённые карточки')} (${unrankedItems.length})
           </span>
           ${
             isOwner
               ? `<button type="button" class="btn-hud" id="quickBatchBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(204,255,0,0.45); color:#ccff00;">
                    ⚡ ${tr('Quick Add to Pool', 'Быстро накидать')}
                  </button>`
               : ''
           }
         </div>
         <div class="unranked-pool__items" data-tier-dropzone="UNRANKED">
           ${
             unrankedItems.length
               ? unrankedItems.map((item) => renderCardHtml(item, isOwner)).join('')
               : `<span class="tier-row__empty">${tr('Drop cards here or use Quick Add to collect items before ranking', 'Перетащи сюда карточки или нажми «Быстро накидать», чтобы собрать список перед оценкой')}</span>`
           }
         </div>
       </div>`
    : '';

  const commentsHtml = comments.length
    ? comments
        .map((c) => {
          const cUsername = c.profiles?.username || 'user';
          const cAuthor = c.profiles?.display_name || cUsername;
          const canDel = currentUser && currentUser.id === c.user_id;
          return `
            <div style="padding:14px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; background:rgba(255,255,255,0.03); display:flex; justify-content:space-between; gap:12px;">
              <div>
                <a href="#/u/${encodeURIComponent(cUsername)}" style="font-size:13px; font-weight:700; color:#ccff00; text-decoration:none; display:inline-block; margin-bottom:4px;">${escapeHtml(cAuthor)}</a>
                <div style="font-size:15px; line-height:1.45;">${escapeHtml(c.body)}</div>
              </div>
              ${
                canDel
                  ? `<button type="button" data-del-comment="${c.id}" style="background:none; border:none; color:#ff5c5c; font-size:16px; cursor:pointer;">✕</button>`
                  : ''
              }
            </div>
          `;
        })
        .join('')
    : `<p style="opacity:0.65; font-size:15px;">${t('noComments')}</p>`;

  const privateBadge =
    list.is_public === false
      ? `<span class="hud-card__badge-private" style="margin-left:8px;">🔒 ${tr('Private', 'Приватный')}</span>`
      : '';

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        <div>
          <h1 class="section-head__title" style="display:flex; align-items:center; flex-wrap:wrap;">
            ${escapeHtml(list.title)}${privateBadge}
          </h1>
          <span class="section-head__tag">
            // ${escapeHtml(formatCategory(list.category))} • ${t('byAuthor')}
            <a href="#/u/${encodeURIComponent(username)}" style="color:inherit; text-decoration:underline;">${escapeHtml(author)}</a>
          </span>
        </div>
      </div>
      <div class="section-head__actions" style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
        <div class="size-switch">
          ${['M', 'L', 'XL']
            .map(
              (sz) =>
                `<button type="button" class="size-switch__btn ${boardCardSize === sz ? 'is-active' : ''}" data-card-size="${sz}">${sz}</button>`
            )
            .join('')}
        </div>
        <button type="button" class="btn-hud ${myVote === 1 ? 'is-active' : ''}" id="voteUpBtn">▲ ${upVotes}</button>
        <button type="button" class="btn-hud ${myVote === -1 ? 'is-active' : ''}" id="voteDownBtn">▼ ${downVotes}</button>
        <button type="button" class="btn-hud" id="exportPngBtn">⬇ PNG</button>
        <button type="button" class="btn-hud" id="cloneListBtn" style="border-color:rgba(204,255,0,0.45); color:#ccff00;">⧉ ${tr('Copy List', 'Копировать себе')}</button>
        ${
          isOwner
            ? `<button type="button" class="btn-hud" id="listSettingsBtn">⚙ ${tr('Settings', 'Настройки')}</button>
               <button type="button" class="btn-hud" id="addItemBtn">${t('addItemBtn')}</button>
               <button type="button" class="btn-hud" id="deleteListBtn" style="border-color:#ff5c5c; color:#ff5c5c;">${t('deleteListBtn')}</button>`
            : ''
        }
      </div>
    </div>

    ${isOwner ? `<p class="drag-hint">${t('dragHint')}</p>` : ''}
    ${genresBar}
    <div class="tier-board ${boardSizeClass}">${rowsHtml}</div>
    ${unrankedHtml}

    <section style="margin-top:36px; max-width:760px;">
      <h3 style="margin-bottom:14px; font-family:'Space Grotesk',sans-serif; font-size:18px;">${t('commentsTitle')} (${comments.length})</h3>
      ${
        currentUser
          ? `<form id="commentForm" style="display:flex; gap:10px; margin-bottom:18px;">
               <input type="text" name="body" required maxlength="500" placeholder="${t('commentPlaceholder')}" style="flex:1; padding:12px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;" />
               <button type="submit" class="btn-hud">${t('postCommentBtn')}</button>
             </form>`
          : `<p style="font-size:14px; opacity:0.75; margin-bottom:14px;">${t('signInToComment')}</p>`
      }
      <div style="display:flex; flex-direction:column; gap:10px;">${commentsHtml}</div>
    </section>
  `;

  appEl.querySelectorAll('[data-card-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      boardCardSize = btn.dataset.cardSize;
      localStorage.setItem('tl_card_size', boardCardSize);
      renderListBoard();
    });
  });

  appEl.querySelectorAll('[data-genre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeListState.selectedGenre = btn.dataset.genre;
      renderListBoard();
    });
  });

  appEl.querySelectorAll('.tier-item').forEach((card) => {
    card.addEventListener('click', () => {
      const item = activeListState.items.find((i) => String(i.id) === String(card.dataset.itemId));
      if (item) openItemViewModal(item, isOwner);
    });
  });

  document.getElementById('exportPngBtn')?.addEventListener('click', exportBoardToPng);
  document.getElementById('cloneListBtn')?.addEventListener('click', cloneCurrentTierlist);
  document.getElementById('listSettingsBtn')?.addEventListener('click', openListSettingsModal);
  document.getElementById('quickBatchBtn')?.addEventListener('click', openQuickBatchModal);
  document.getElementById('addItemBtn')?.addEventListener('click', () => openItemEditorModal(null));
  document.getElementById('deleteListBtn')?.addEventListener('click', async () => {
    if (!confirm(t('confirmDeleteList'))) return;
    await deleteTierlist(list.id);
    window.location.hash = '#/';
  });

  if (isOwner && selectedGenre === 'ALL') {
    let draggedEl = null;

    const getDragAfterElement = (zone, clientX, clientY) => {
      const siblings = Array.from(zone.querySelectorAll('.tier-item:not(.is-dragging)'));
      for (const child of siblings) {
        const box = child.getBoundingClientRect();
        if (clientY < box.top - 4) {
          return child;
        }
        if (clientY >= box.top - 4 && clientY <= box.bottom + 4) {
          if (clientX < box.left + box.width / 2) {
            return child;
          }
        }
      }
      return null;
    };

    const syncBoardCountersAndEmpty = () => {
      appEl.querySelectorAll('.tier-row').forEach((rowEl) => {
        const zone = rowEl.querySelector('[data-tier-dropzone]');
        const countEl = rowEl.querySelector('.tier-row__count');
        const count = zone ? zone.querySelectorAll('.tier-item').length : 0;
        if (countEl) countEl.textContent = String(count);
        if (zone) {
          const emptyEl = zone.querySelector('.tier-row__empty');
          if (count === 0 && !emptyEl) {
            zone.innerHTML = `<div class="tier-row__empty">${t('emptyTier')}</div>`;
          } else if (count > 0 && emptyEl) {
            emptyEl.remove();
          }
        }
      });

      const poolEl = appEl.querySelector('.unranked-pool');
      if (poolEl) {
        const zone = poolEl.querySelector('[data-tier-dropzone]');
        const titleEl = poolEl.querySelector('.unranked-pool__title');
        const count = zone ? zone.querySelectorAll('.tier-item').length : 0;
        if (titleEl) {
          titleEl.textContent = `${tr('Unranked Pool', 'Нераспределённые карточки')} (${count})`;
        }
        if (zone) {
          const emptyEl = zone.querySelector('.tier-row__empty');
          if (count === 0 && !emptyEl) {
            zone.innerHTML = `<span class="tier-row__empty">${tr('Drop cards here or use Quick Add to collect items before ranking', 'Перетащи сюда карточки или нажми «Быстро накидать», чтобы собрать список перед оценкой')}</span>`;
          } else if (count > 0 && emptyEl) {
            emptyEl.remove();
          }
        }
      }
    };

    appEl.querySelectorAll('.tier-item').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        draggedItemId = card.dataset.itemId;
        draggedEl = card;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', draggedItemId);
        }
        requestAnimationFrame(() => {
          card.classList.add('is-dragging');
        });
      });

      card.addEventListener('dragend', () => {
        card.classList.remove('is-dragging');
        appEl.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        draggedEl = null;
        draggedItemId = null;

        syncBoardCountersAndEmpty();

        const itemMap = new Map(activeListState.items.map((it) => [String(it.id), it]));
        const newOrderedItems = [];
        const updates = [];

        appEl.querySelectorAll('[data-tier-dropzone]').forEach((zone) => {
          const zoneKey = zone.dataset.tierDropzone;
          const zoneCards = Array.from(zone.querySelectorAll('.tier-item'));
          zoneCards.forEach((el, idx) => {
            const it = itemMap.get(String(el.dataset.itemId));
            if (it) {
              it.tier = zoneKey;
              it.position = idx + 1;
              newOrderedItems.push(it);
              updates.push({ id: it.id, tier: zoneKey, position: it.position });
            }
          });
        });

        activeListState.items.forEach((it) => {
          if (!newOrderedItems.includes(it)) newOrderedItems.push(it);
        });
        activeListState.items = newOrderedItems;

        if (updates.length) {
          saveItemsOrder(updates).catch((err) => console.error(err));
        }
      });
    });

    appEl.querySelectorAll('.tier-row, .unranked-pool').forEach((container) => {
      const zone = container.querySelector('[data-tier-dropzone]');
      if (!zone) return;

      container.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (!draggedEl) return;

        appEl.querySelectorAll('.is-drag-over').forEach((el) => {
          if (el !== container) el.classList.remove('is-drag-over');
        });
        container.classList.add('is-drag-over');

        zone.querySelector('.tier-row__empty')?.remove();
        const afterEl = getDragAfterElement(zone, e.clientX, e.clientY);
        if (afterEl == null) {
          if (zone.lastElementChild !== draggedEl) {
            zone.appendChild(draggedEl);
          }
        } else if (afterEl !== draggedEl && draggedEl.nextElementSibling !== afterEl) {
          zone.insertBefore(draggedEl, afterEl);
        }
      });

      container.addEventListener('drop', (e) => {
        e.preventDefault();
      });
    });
  }

  const handleVote = async (targetVote) => {
    if (!currentUser) {
      openAuthModal('signin');
      return;
    }
    await toggleVote({
      userId: currentUser.id,
      tierlistId: list.id,
      currentVote: myVote,
      targetVote
    });
    await loadAndRenderList(list.id);
  };
  document.getElementById('voteUpBtn')?.addEventListener('click', () => handleVote(1));
  document.getElementById('voteDownBtn')?.addEventListener('click', () => handleVote(-1));

  document.getElementById('commentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get('body') || '').trim();
    if (!body) return;
    await addComment({ userId: currentUser.id, tierlistId: list.id, body });
    await loadAndRenderList(list.id);
  });

  appEl.querySelectorAll('[data-del-comment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deleteComment(btn.dataset.delComment);
      await loadAndRenderList(list.id);
    });
  });
}

/* ---------- ROUTER ---------- */
function route() {
  const hash = window.location.hash || '#/';
  const listMatch = hash.match(/^#\/list\/([0-9a-f-]+)$/i);
  const userMatch = hash.match(/^#\/u\/([^/?#]+)$/i);

  if (listMatch) {
    loadAndRenderList(listMatch[1]);
  } else if (hash === '#/me') {
    activeListState = null;
    renderUserProfileView('__me__');
  } else if (userMatch) {
    activeListState = null;
    renderUserProfileView(decodeURIComponent(userMatch[1]));
  } else {
    activeListState = null;
    renderFeedView();
  }
}

modalEl.addEventListener('click', (e) => {
  if (e.target.hasAttribute('data-close-modal')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalEl.classList.contains('is-open')) closeModal();
});
window.addEventListener('hashchange', route);

async function init() {
  setLang(getLang());
  currentUser = await getCurrentUser();
  await syncCurrentUserProfile();
  renderHeader();
  route();

  supabase.auth.onAuthStateChange(async (_event, session) => {
    currentUser = session?.user || null;
    await syncCurrentUserProfile();
    renderHeader();
  });
}

init();