import { createFeedLoader, PAGE_SIZE } from './feed-data.js';
import { t } from '../i18n.js';
import { CATEGORIES, appEl, state, feedState } from './store.js';
import { escapeHtml, tr, formatCategory } from './shared.js';
import { openHowToUseModal } from './guide.js';
import { openCreateTierlistModal } from './list-settings.js';
import { buildTierlistCardsHtml, bindCardNavigation, cardSkeletons } from './cards.js';
import { openMergeTierlistsModal } from './compare-and-group.js';

/* ---------- FEED VIEW (#/) ---------- */
export function renderFeedView() {
  const hideOnboarding = localStorage.getItem('tl_hide_onboarding') === '1';

  const onboardingHtml = hideOnboarding
    ? ''
    : `<div class="onboarding-banner" id="onboardingBanner">
         <div class="onboarding-banner__content">
           <div class="onboarding-banner__title">
             <span>👋 ${tr('First time here?', 'Впервые на сайте?')}</span>
             ${tr('Create your tier list or rank a friend’s list in 1 minute', 'Собери свой тир-лист или пройди список друга за 1 минуту')}
           </div>
           <div class="onboarding-banner__text">
             ${tr(
               'Auto-search covers, 1v1 Elo Duels, Pool Roulette, spoiler-free links, and Squad Merge for your whole group.',
               'Автопоиск обложек, дуэли 1 на 1, рулетка из пула, ссылки без спойлеров и сводный тир-лист всей компании.'
             )}
           </div>
         </div>
         <div class="onboarding-banner__actions">
           <button type="button" class="btn-hud" id="bannerOpenGuideBtn" style="border-color:#ccff00; color:#ccff00; min-height:38px; padding:6px 14px !important;">
             📖 ${tr('Open Guide', 'Открыть инструкцию')}
           </button>
           <button type="button" class="onboarding-banner__close" id="bannerCloseBtn" title="${tr('Hide', 'Скрыть')}">✕</button>
         </div>
       </div>`;

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <h1 class="section-head__title">${t('feedTitle')}</h1>
        <span class="section-head__tag">${t('feedTag')}</span>
      </div>
      <div class="section-head__actions" style="display:flex; gap:10px; flex-wrap:wrap;">
        <button type="button" class="btn-hud" id="openSquadMergeFeedBtn" style="border-color:rgba(0,229,255,0.5); color:#67e8f9;">
          👥 ${tr('Squad Merge', 'Сводный тир-лист')}
        </button>
        <button type="button" class="btn-hud" id="createTierlistBtn">${t('createBtn')}</button>
      </div>
    </div>

    ${onboardingHtml}

    ${state.currentUser ? `<div class="friend-actions feed-switch">
      <button class="genre-chip is-active" data-stream="public" aria-pressed="true">${tr('Community', 'Общая лента')}</button>
      <button class="genre-chip" data-stream="friends" aria-pressed="false">👥 ${tr('Friends feed', 'Лента друзей')}</button>
    </div>` : ''}
    <div class="filter-bar" style="margin-bottom:20px;">
      <div class="filter-bar__genres" id="feedCategoryTabs">
        ${CATEGORIES.map((cat) => {
          const label = cat === 'ALL' ? tr('All', 'Все') : formatCategory(cat);
          return `<button type="button" class="genre-chip ${feedState.category === cat ? 'is-active' : ''}" data-feed-cat="${cat}">${escapeHtml(label)}</button>`;
        }).join('')}
      </div>
      <div class="filter-bar__controls">
        <input
          type="search"
          id="feedSearchInput"
          class="feed-search"
          value="${escapeHtml(feedState.search)}"
          placeholder="${tr('Search by title or author...', 'Поиск по названию или автору...')}"
        />
        <select id="feedSortSelect" class="sort-control__select">
          <option value="newest" ${feedState.sort === 'newest' ? 'selected' : ''}>${tr('Newest', 'Новые')}</option>
          <option value="top" ${feedState.sort === 'top' ? 'selected' : ''}>${tr('Most Liked', 'По лайкам')}</option>
          <option value="items" ${feedState.sort === 'items' ? 'selected' : ''}>${tr('Most Items', 'По карточкам')}</option>
        </select>
      </div>
    </div>

    <div id="feedBody" class="hud-grid"></div>
    <div id="feedStatus"></div>
    <div class="feed-more">
      <button type="button" class="btn-hud" id="feedMore" hidden>${tr('Load more', 'Загрузить ещё')}</button>
    </div>
  `;

  document.getElementById('bannerOpenGuideBtn')?.addEventListener('click', openHowToUseModal);
  document.getElementById('bannerCloseBtn')?.addEventListener('click', () => {
    localStorage.setItem('tl_hide_onboarding', '1');
    document.getElementById('onboardingBanner')?.remove();
  });

  document.getElementById('openSquadMergeFeedBtn')?.addEventListener('click', () => openMergeTierlistsModal());
  document.getElementById('createTierlistBtn')?.addEventListener('click', openCreateTierlistModal);

  const grid = document.getElementById('feedBody');
  const status = document.getElementById('feedStatus');
  const more = document.getElementById('feedMore');
  let loadPage = createFeedLoader();
  let friendsOnly = false;
  const streams = appEl.querySelectorAll('[data-stream]');
  streams.forEach(btn => btn.addEventListener('click', () => {
    friendsOnly = btn.dataset.stream === 'friends';
    streams.forEach(el => {
      el.classList.toggle('is-active', el === btn);
      el.setAttribute('aria-pressed', String(el === btn));
    });
    loadPage = createFeedLoader(friendsOnly);
    reset();
  }));
  let offset = 0;
  let controller;
  let timer;
  bindCardNavigation(grid);

  async function showPage(signal) {
    if (!grid.isConnected || signal.aborted) return;
    more.hidden = true;
    status.innerHTML = cardSkeletons(offset ? 3 : 6);
    try {
      const { rows, hasMore } = await loadPage(feedState, offset, signal);
      if (signal.aborted || !grid.isConnected) return;
      status.replaceChildren();
      if (!rows.length && !offset) {
        const message = feedState.search.trim() || feedState.category !== 'ALL'
          ? tr('No tier lists match your filters.', 'По вашему запросу ничего не найдено.')
          : friendsOnly ? tr('No posts from friends yet.', 'У друзей пока нет публикаций.') : t('emptyFeed');
        status.innerHTML = `<div class="state-box">${escapeHtml(message)}</div>`;
        return;
      }
      grid.insertAdjacentHTML('beforeend', buildTierlistCardsHtml(rows, offset));
      offset += PAGE_SIZE;
      more.hidden = !hasMore;
    } catch (error) {
      if (signal.aborted || !grid.isConnected) return;
      status.textContent = error.message;
      more.hidden = false;
    }
  }

  function reset(delay = 0) {
    clearTimeout(timer);
    controller?.abort();
    controller = new AbortController();
    offset = 0;
    grid.replaceChildren();
    more.hidden = true;
    status.replaceChildren();
    if (delay) timer = setTimeout(() => showPage(controller.signal), delay);
    else showPage(controller.signal);
  }

  more.addEventListener('click', () => showPage(controller.signal));
  const tabs = appEl.querySelectorAll('[data-feed-cat]');
  tabs.forEach(btn => btn.addEventListener('click', () => {
    feedState.category = btn.dataset.feedCat;
    tabs.forEach(tab => tab.classList.toggle('is-active', tab === btn));
    reset();
  }));
  document.getElementById('feedSearchInput').addEventListener('input', event => {
    feedState.search = event.target.value;
    reset(200);
  });
  document.getElementById('feedSortSelect').addEventListener('change', event => {
    feedState.sort = event.target.value;
    reset();
  });
  reset();
}
