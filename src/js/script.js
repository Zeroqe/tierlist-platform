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
const appEl = document.getElementById('app');
const headerControlsEl = document.getElementById('headerControls');
const headerSubtitleEl = document.getElementById('headerSubtitle');
const modalEl = document.getElementById('reviewModal');
const modalContentEl = document.getElementById('modalContent');

let currentUser = null;
let activeListState = null; // { list, items, votes, comments, selectedGenre }
let draggedItemId = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

/* ---------- HEADER ---------- */
function renderHeader() {
  if (headerSubtitleEl) headerSubtitleEl.textContent = t('subtitle');
  const lang = getLang();

  const authHtml = currentUser
    ? `<span style="font-size:13px; opacity:0.8;">${escapeHtml(currentUser.email)}</span>
       <button type="button" class="btn-hud" id="signOutBtn">${t('signOutBtn')}</button>`
    : `<button type="button" class="btn-hud" id="openAuthBtn">${t('signInBtn')}</button>`;

  headerControlsEl.innerHTML = `
    <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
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

  document.getElementById('openAuthBtn')?.addEventListener('click', () => openAuthModal('signin'));
  document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    await signOut();
    currentUser = null;
    renderHeader();
    route();
  });
}

/* ---------- AUTH MODAL ---------- */
function openAuthModal(mode = 'signin') {
  const isSignUp = mode === 'signup';
  const inputStyle =
    'padding:10px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${isSignUp ? t('authTitleSignUp') : t('authTitleSignIn')}</h2>
    <form id="authForm" style="display:flex; flex-direction:column; gap:12px;">
      ${
        isSignUp
          ? `<label style="display:flex; flex-direction:column; gap:6px; font-size:13px;">
               <span>${t('usernameLabel')}</span>
               <input type="text" name="username" required minlength="3" placeholder="zeroqe" style="${inputStyle}" />
             </label>`
          : ''
      }
      <label style="display:flex; flex-direction:column; gap:6px; font-size:13px;">
        <span>${t('emailLabel')}</span>
        <input type="email" name="email" required placeholder="you@example.com" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:13px;">
        <span>${t('passwordLabel')}</span>
        <input type="password" name="password" required minlength="6" placeholder="••••••" style="${inputStyle}" />
      </label>
      <div id="authError" style="color:#ff5c5c; font-size:13px;"></div>
      <button type="submit" class="btn-hud" style="justify-content:center; margin-top:4px;">
        ${isSignUp ? t('submitSignUp') : t('submitSignIn')}
      </button>
      <button type="button" id="switchAuthMode" style="background:none; border:none; color:#ccff00; cursor:pointer; font-size:13px; text-align:left; padding:4px 0;">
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
    'padding:10px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${t('createModalTitle')}</h2>
    <form id="createListForm" style="display:flex; flex-direction:column; gap:12px;">
      <label style="display:flex; flex-direction:column; gap:6px; font-size:13px;">
        <span>${t('listTitleLabel')}</span>
        <input type="text" name="title" required maxlength="80" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:13px;">
        <span>${t('categoryLabel')}</span>
        <select name="category" style="${inputStyle}">
          <option value="Games">${t('catGames')}</option>
          <option value="Movies">${t('catMovies')}</option>
          <option value="TV Series">${t('catSeries')}</option>
          <option value="Other">${t('catOther')}</option>
        </select>
      </label>
      <div id="createError" style="color:#ff5c5c; font-size:13px;"></div>
      <div style="display:flex; gap:10px; margin-top:4px;">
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
    <div class="state-box">${t('loading')}</div>
  `;

  document.getElementById('createTierlistBtn')?.addEventListener('click', openCreateTierlistModal);

  try {
    const lists = await fetchPublicTierlists();
    if (!lists.length) {
      appEl.querySelector('.state-box').textContent = t('emptyFeed');
      return;
    }

    const cardsHtml = lists
      .map((list, idx) => {
        const num = String(idx + 1).padStart(2, '0');
        const author = list.profiles?.display_name || list.profiles?.username || 'user';
        const count = list.tier_items?.[0]?.count ?? 0;
        const score = (list.tierlist_votes || []).reduce((acc, v) => acc + v.vote, 0);
        const scoreBadge = score !== 0 ? ` • ${score > 0 ? '+' + score : score} ★` : '';

        return `
          <a href="#/list/${list.id}" class="hud-card">
            <div>
              <div class="hud-card__top">
                <span class="hud-card__num">#${num}</span>
                <span class="hud-card__meta">${escapeHtml(list.category)}</span>
              </div>
              <h2 class="hud-card__title">${escapeHtml(list.title)}</h2>
            </div>
            <div class="hud-card__footer">
              <span>${t('byAuthor')} ${escapeHtml(author)} • ${count} ${t('itemsCount')}${scoreBadge}</span>
              <span class="hud-card__arrow">→</span>
            </div>
          </a>
        `;
      })
      .join('');

    appEl.querySelector('.state-box').outerHTML = `<div class="hud-grid">${cardsHtml}</div>`;
  } catch (err) {
    appEl.querySelector('.state-box').textContent = err.message;
  }
}

/* ---------- ADD / EDIT ITEM MODAL ---------- */
function openItemEditorModal(existingItem = null) {
  const { list, items } = activeListState;
  const inputStyle =
    'padding:10px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:14px;">${existingItem ? t('itemModalEdit') : t('itemModalAdd')}</h2>

    ${
      !existingItem
        ? `<div style="margin-bottom:14px; padding:10px; border-radius:8px; background:rgba(204,255,0,0.05); border:1px solid rgba(204,255,0,0.25);">
             <div style="font-size:12px; color:#ccff00; margin-bottom:6px;">
               ⚡ Quick Auto-Fill (${escapeHtml(list.category)})
             </div>
             <div style="display:flex; gap:8px;">
               <input type="text" id="mediaSearchInput" placeholder="Dota 2, Cyberpunk, Interstellar..." style="${inputStyle}" />
               <button type="button" class="btn-hud" id="mediaSearchBtn">Search</button>
             </div>
             <div id="mediaSearchResults" style="display:grid; grid-template-columns:repeat(3, 1fr); gap:8px; margin-top:8px;"></div>
           </div>`
        : ''
    }

    <form id="itemEditorForm" style="display:flex; flex-direction:column; gap:10px;">
      <div style="display:grid; grid-template-columns: 1fr 110px; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
          <span>${t('itemTitleLabel')}</span>
          <input type="text" name="title" required value="${escapeHtml(existingItem?.title || '')}" style="${inputStyle}" />
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
          <span>${t('itemTierLabel')}</span>
          <select name="tier" style="${inputStyle}">
            ${TIERS.map(
              (tr) => `<option value="${tr}" ${(existingItem?.tier || 'S') === tr ? 'selected' : ''}>${tr}</option>`
            ).join('')}
          </select>
        </label>
      </div>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
        <span>${t('itemImageLabel')}</span>
        <input type="url" name="image_url" placeholder="https://..." value="${escapeHtml(existingItem?.image_url || '')}" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
        <span>${t('itemGenresLabel')}</span>
        <input type="text" name="genres" placeholder="RPG, Action, Open World" value="${escapeHtml((existingItem?.genres || []).join(', '))}" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
        <span>${t('itemReasonLabel')}</span>
        <textarea name="reason" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.reason || '')}</textarea>
      </label>
      <div style="display:grid; grid-template-columns: 1fr 1fr; gap:10px;">
        <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
          <span>${t('itemProsLabel')}</span>
          <textarea name="pros" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.pros || '')}</textarea>
        </label>
        <label style="display:flex; flex-direction:column; gap:4px; font-size:13px;">
          <span>${t('itemConsLabel')}</span>
          <textarea name="cons" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.cons || '')}</textarea>
        </label>
      </div>
      <div id="itemFormError" style="color:#ff5c5c; font-size:13px;"></div>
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
  const searchBtn = document.getElementById('mediaSearchBtn');
  const resultsBox = document.getElementById('mediaSearchResults');
  const formEl = document.getElementById('itemEditorForm');

  const runSearch = async () => {
    const q = searchInput?.value || '';
    if (q.trim().length < 2) return;
    resultsBox.innerHTML = `<div style="grid-column:1/-1; font-size:12px; opacity:0.7;">${t('loading')}</div>`;
    const found = await searchMedia(q, list.category);

    if (!found.length) {
      resultsBox.innerHTML = `<div style="grid-column:1/-1; font-size:12px; opacity:0.7;">Nothing found</div>`;
      return;
    }

    resultsBox.innerHTML = found
      .map(
        (item, idx) => `
        <button type="button" data-pick-idx="${idx}" style="display:flex; align-items:center; gap:8px; padding:6px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.12); color:#fff; cursor:pointer; text-align:left;">
          <img src="${escapeHtml(item.image_url)}" alt="" style="width:34px; height:48px; object-fit:cover; border-radius:4px; flex-shrink:0;" onerror="this.style.display='none'" />
          <span style="font-size:11px; line-height:1.25; overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;">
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
        formEl.elements.title.value = picked.title;
        formEl.elements.image_url.value = picked.image_url;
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

/* ---------- VIEW ITEM DETAILS MODAL (твои оригинальные классы _modal.scss + _filters.scss) ---------- */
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
  const author = list.profiles?.display_name || list.profiles?.username || 'user';

  const allGenres = [...new Set(items.flatMap((i) => i.genres || []))];
  const filteredItems =
    selectedGenre === 'ALL'
      ? items
      : items.filter((i) => (i.genres || []).includes(selectedGenre));

  const upVotes = votes.filter((v) => v.vote === 1).length;
  const downVotes = votes.filter((v) => v.vote === -1).length;
  const myVote = currentUser ? votes.find((v) => v.user_id === currentUser.id)?.vote || 0 : 0;

  /* Твои оригинальные классы .filter-bar / .filter-bar__genres / .genre-chip */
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

  /* Твои оригинальные классы .tier-row / .tier-item__img / .tier-item__hint / .tier-item__fallback */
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
              <div class="tier-item" data-item-id="${item.id}" draggable="${isOwner ? 'true' : 'false'}" style="${item.image_url ? `--bg-img: url('${safeUrl}')` : ''}">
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
          const cAuthor = c.profiles?.display_name || c.profiles?.username || 'user';
          const canDel = currentUser && currentUser.id === c.user_id;
          return `
            <div style="padding:12px; border:1px solid rgba(255,255,255,0.08); border-radius:8px; background:rgba(255,255,255,0.02); display:flex; justify-content:space-between; gap:12px;">
              <div>
                <div style="font-size:12px; color:#ccff00; margin-bottom:4px;">${escapeHtml(cAuthor)}</div>
                <div style="font-size:14px; line-height:1.45;">${escapeHtml(c.body)}</div>
              </div>
              ${
                canDel
                  ? `<button type="button" data-del-comment="${c.id}" style="background:none; border:none; color:#ff5c5c; cursor:pointer;">✕</button>`
                  : ''
              }
            </div>
          `;
        })
        .join('')
    : `<p style="opacity:0.6; font-size:14px;">${t('noComments')}</p>`;

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        <div>
          <h1 class="section-head__title">${escapeHtml(list.title)}</h1>
          <span class="section-head__tag">// ${escapeHtml(list.category)} • ${t('byAuthor')} ${escapeHtml(author)}</span>
        </div>
      </div>
      <div class="section-head__actions" style="display:flex; gap:8px; flex-wrap:wrap; align-items:center;">
        <button type="button" class="btn-hud ${myVote === 1 ? 'is-active' : ''}" id="voteUpBtn">▲ ${upVotes}</button>
        <button type="button" class="btn-hud ${myVote === -1 ? 'is-active' : ''}" id="voteDownBtn">▼ ${downVotes}</button>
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
    <div class="tier-board">${rowsHtml}</div>

    <section style="margin-top:32px; max-width:760px;">
      <h3 style="margin-bottom:12px; font-family:'Space Grotesk',sans-serif;">${t('commentsTitle')} (${comments.length})</h3>
      ${
        currentUser
          ? `<form id="commentForm" style="display:flex; gap:10px; margin-bottom:16px;">
               <input type="text" name="body" required maxlength="500" placeholder="${t('commentPlaceholder')}" style="flex:1; padding:10px 12px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff;" />
               <button type="submit" class="btn-hud">${t('postCommentBtn')}</button>
             </form>`
          : `<p style="font-size:13px; opacity:0.75; margin-bottom:14px;">${t('signInToComment')}</p>`
      }
      <div style="display:flex; flex-direction:column; gap:10px;">${commentsHtml}</div>
    </section>
  `;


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
        TIERS.forEach((tr) => {
          remaining
            .filter((i) => i.tier === tr)
            .forEach((item, index) => {
              item.position = index + 1;
              updates.push({ id: item.id, tier: tr, position: item.position });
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
  const match = hash.match(/^#\/list\/([0-9a-f-]+)$/i);
  if (match) {
    loadAndRenderList(match[1]);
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
  renderHeader();
  route();

  supabase.auth.onAuthStateChange((_event, session) => {
    currentUser = session?.user || null;
    renderHeader();
  });
}

init();