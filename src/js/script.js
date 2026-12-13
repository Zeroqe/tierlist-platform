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

const TIERS = ['S', 'A', 'B', 'C', 'D'];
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

function formatCategory(cat) {
  if (cat === 'Games') return t('catGames');
  if (cat === 'Movies') return t('catMovies');
  if (cat === 'TV Series') return t('catSeries');
  if (cat === 'Other') return t('catOther');
  return cat;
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
      closeModal();
      window.location.hash = `#/list/${created.id}`;
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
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

/* ---------- РЕНДЕР КАРТОЧЕК СПИСКОВ ---------- */
function buildTierlistCardsHtml(lists) {
  return lists
    .map((list, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const username = list.profiles?.username || 'user';
      const author = list.profiles?.display_name || username;
      const count = list.tier_items?.[0]?.count ?? 0;
      const score = (list.tierlist_votes || []).reduce((acc, v) => acc + v.vote, 0);
      const scoreBadge = score !== 0 ? ` • ${score > 0 ? '+' + score : score} ★` : '';

      return `
        <div class="hud-card" data-open-list="${list.id}" style="cursor:pointer;">
          <div>
            <div class="hud-card__top">
              <span class="hud-card__num">#${num}</span>
              <span class="hud-card__meta">${escapeHtml(formatCategory(list.category))}</span>
            </div>
            <h2 class="hud-card__title">${escapeHtml(list.title)}</h2>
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
        filtered = [...filtered].sort(
          (a, b) => (b.tier_items?.[0]?.count ?? 0) - (a.tier_items?.[0]?.count ?? 0)
        );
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

    const { data: lists, error: listErr } = await supabase
      .from('tierlists')
      .select(`
        id, title, category, created_at,
        profiles:user_id ( username, display_name ),
        tier_items ( count ),
        tierlist_votes ( vote )
      `)
      .eq('user_id', profile.id)
      .eq('is_public', true)
      .order('created_at', { ascending: false });

    if (listErr) throw listErr;

    const totalItems = (lists || []).reduce((acc, l) => acc + (l.tier_items?.[0]?.count ?? 0), 0);
    const totalScore = (lists || []).reduce(
      (acc, l) => acc + (l.tierlist_votes || []).reduce((s, v) => s + v.vote, 0),
      0
    );
    const isOwnProfile = Boolean(currentUser && currentUser.id === profile.id);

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
      gridEl.textContent = tr('This user has not published any tier lists yet.', 'У этого автора пока нет публичных тир-листов.');
    } else {
      gridEl.className = 'hud-grid';
      gridEl.innerHTML = buildTierlistCardsHtml(lists);
      bindCardNavigation(gridEl);
    }
  } catch (err) {
    appEl.innerHTML = `<div class="state-box">${escapeHtml(err.message)}</div>`;
  }
}

/* ---------- ADD / EDIT ITEM MODAL ---------- */
function openItemEditorModal(existingItem = null) {
  const { list, items } = activeListState;
  const defaultSearchSource = ['Games', 'Movies', 'TV Series'].includes(list.category)
    ? list.category
    : 'Games';

  const inputStyle =
    'padding:12px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${existingItem ? t('itemModalEdit') : t('itemModalAdd')}</h2>

    ${
      !existingItem
        ? `<div style="margin-bottom:16px; padding:12px; border-radius:10px; background:rgba(204,255,0,0.06); border:1px solid rgba(204,255,0,0.3);">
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
               <input type="text" id="mediaSearchInput" placeholder="${tr('Type title (game, movie, series)...', 'Введите название игры, фильма или сериала...')}" style="${inputStyle}" />
               <button type="button" class="btn-hud" id="mediaSearchBtn" style="flex-shrink:0;">${tr('Search', 'Найти')}</button>
             </div>
             <div id="mediaSearchResults" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; margin-top:10px;"></div>
           </div>`
        : ''
    }

    <form id="itemEditorForm" style="display:flex; flex-direction:column; gap:12px;">
      <div style="display:grid; grid-template-columns: 1fr 110px; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemTitleLabel')}</span>
          <input type="text" name="title" required value="${escapeHtml(existingItem?.title || '')}" style="${inputStyle}" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemTierLabel')}</span>
          <select name="tier" style="${inputStyle}">
            ${TIERS.map(
              (trKey) => `<option value="${trKey}" ${(existingItem?.tier || 'S') === trKey ? 'selected' : ''}>${trKey}</option>`
            ).join('')}
          </select>
        </label>
      </div>
      <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
        <span>${t('itemImageLabel')}</span>
        <input type="url" name="image_url" placeholder="https://..." value="${escapeHtml(existingItem?.image_url || '')}" style="${inputStyle}" />
      </label>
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
        formEl.elements.image_url.value = imgEl?.src || picked.image_url;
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
        image_url: String(fd.get('image_url') || '').trim() || null,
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
  const poster = item.image_url
    ? `<div class="modal__poster-box">
         <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.title)}" class="modal__poster" />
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
        <div class="modal__tier-badge" data-tier="${escapeHtml(item.tier)}">TIER ${escapeHtml(item.tier)}</div>
        <h2 class="modal__title" style="margin-bottom:10px;">${escapeHtml(item.title)}</h2>
        ${genresHtml}
        ${
          isOwner
            ? `<button type="button" class="btn-hud" id="editFromViewBtn" style="margin-bottom:12px;">✎ ${t('editItemBtn')}</button>`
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
    // Прогоняем картинки через CORS-прокси wsrv.nl, чтобы html2canvas мог отрисовать TMDB и RAWG
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            const cleanUrl = img.src.replace(/^https?:\/\//, '');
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
    // Возвращаем исходные прямые ссылки на доску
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

function renderListBoard() {
  const { list, items, votes, comments, selectedGenre } = activeListState;
  const isOwner = Boolean(currentUser && currentUser.id === list.user_id);
  const username = list.profiles?.username || 'user';
  const author = list.profiles?.display_name || username;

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

  const rowsHtml = TIERS.map((tier) => {
    const tierItems = filteredItems.filter((i) => i.tier === tier);
    const cardsHtml = tierItems.length
      ? tierItems
          .map((item) => {
            const safeUrl = escapeHtml(item.image_url || '');
            const media = item.image_url
              ? `<img class="tier-item__img" src="${safeUrl}" alt="${escapeHtml(item.title)}" loading="lazy" />`
              : `<div class="tier-item__fallback">${escapeHtml(item.title)}</div>`;
            return `
              <div class="tier-item" data-item-id="${item.id}" draggable="${isOwner ? 'true' : 'false'}">
                ${media}
                <div class="tier-item__hint">${escapeHtml(item.title)}</div>
              </div>
            `;
          })
          .join('')
      : `<div class="tier-row__empty">${t('emptyTier')}</div>`;

    return `
      <div class="tier-row" data-tier="${tier}">
        <div class="tier-row__label">
          <span>${tier}</span>
          <span class="tier-row__count">${tierItems.length}</span>
        </div>
        <div class="tier-row__items" data-tier-dropzone="${tier}">${cardsHtml}</div>
      </div>
    `;
  }).join('');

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

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        <div>
          <h1 class="section-head__title">${escapeHtml(list.title)}</h1>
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
            ? `<button type="button" class="btn-hud" id="addItemBtn">${t('addItemBtn')}</button>
               <button type="button" class="btn-hud" id="deleteListBtn" style="border-color:#ff5c5c; color:#ff5c5c;">${t('deleteListBtn')}</button>`
            : ''
        }
      </div>
    </div>

    ${isOwner ? `<p class="drag-hint">${t('dragHint')}</p>` : ''}
    ${genresBar}
    <div class="tier-board ${boardSizeClass}">${rowsHtml}</div>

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
      const item = items.find((i) => i.id === card.dataset.itemId);
      if (item) openItemViewModal(item, isOwner);
    });
  });

  document.getElementById('exportPngBtn')?.addEventListener('click', exportBoardToPng);
  document.getElementById('cloneListBtn')?.addEventListener('click', cloneCurrentTierlist);
  document.getElementById('addItemBtn')?.addEventListener('click', () => openItemEditorModal(null));
  document.getElementById('deleteListBtn')?.addEventListener('click', async () => {
    if (!confirm(t('confirmDeleteList'))) return;
    await deleteTierlist(list.id);
    window.location.hash = '#/';
  });

  if (isOwner && selectedGenre === 'ALL') {
    appEl.querySelectorAll('.tier-item').forEach((card) => {
      card.addEventListener('dragstart', () => {
        draggedItemId = card.dataset.itemId;
        card.classList.add('is-dragging');
      });
      card.addEventListener('dragend', () => {
        card.classList.remove('is-dragging');
      });
    });

    appEl.querySelectorAll('[data-tier-dropzone]').forEach((zone) => {
      zone.addEventListener('dragover', (e) => e.preventDefault());
      zone.addEventListener('drop', async (e) => {
        e.preventDefault();
        if (!draggedItemId) return;
        const targetTier = zone.dataset.tierDropzone;
        const moved = items.find((i) => i.id === draggedItemId);
        draggedItemId = null;
        if (!moved) return;

        const remaining = items.filter((i) => i.id !== moved.id);
        moved.tier = targetTier;
        remaining.push(moved);

        const updates = [];
        TIERS.forEach((trKey) => {
          remaining
            .filter((i) => i.tier === trKey)
            .forEach((item, index) => {
              item.position = index + 1;
              updates.push({ id: item.id, tier: trKey, position: item.position });
            });
        });

        activeListState.items = remaining;
        renderListBoard();
        await saveItemsOrder(updates);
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