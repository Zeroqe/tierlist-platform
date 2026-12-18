import { setPageMetadata } from './list-url.js';
import { isDraft, draftNotice, fetchTierlistDetails } from './drafts.js';
import { cardSkeletons } from './cards.js';
import { deleteTierlist, toggleVote, addComment, deleteComment } from '../supabase.js';
import { t } from '../i18n.js';
import { appEl, state } from './store.js';
import { escapeHtml, tr, isTouchDevice, getListVisibility, getVisibilityBadgeHtml, getCleanListUrl, getNoSpoilerTemplateUrl, copyShareUrl, isItemContain, getCleanImageUrl, getThumbImageUrl, getListTiers, getContrastTextColor, formatCategory } from './shared.js';
import { openAuthModal, saveDraftToProfile } from './auth.js';
import { openListSettingsModal, cloneCurrentTierlist } from './list-settings.js';
import { openRouletteModal, openDuelsModal } from './duels-and-roulette.js';
import { openMergeTierlistsModal, openBoardStatsModal, openCompareModal } from './compare-and-group.js';
import { openQuickBatchModal, openItemEditorModal } from './item-editor.js';
import { openItemViewModal } from './item-view.js';
import { exportBoardToPng } from './export-png.js';
import { bindDragAndDrop } from './drag-and-drop.js';

/* ---------- SINGLE TIER LIST VIEW (/list/:id) ---------- */
export async function loadAndRenderList(id, { autoCompareTargetId = null, isSpoilerFreeTemplate = false, compareSource } = {}) {
  const url = window.location.href;
  appEl.innerHTML = cardSkeletons();
  state.lastMoveSnapshot = null;

  try {
    const data = await fetchTierlistDetails(id);
    if (window.location.href !== url) return;
    const visibility = getListVisibility(data.list);
    const isOwner = Boolean(state.currentUser && state.currentUser.id === data.list.user_id);

    if (visibility === 'private' && !isOwner) {
      setPageMetadata();
      appEl.innerHTML = `
        <div class="section-head">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        </div>
        <div class="state-box">
          🔒 ${tr('This tier list is private and only visible to its author.', 'Этот тир-лист закрыт автором и доступен только ему.')}
        </div>
      `;
      return;
    }

    setPageMetadata(isDraft(id) ? null : data.list);
    const isSameList = state.activeListState?.list?.id === id;
    state.activeListState = {
      ...data,
      compareSource: data.list.compareSource || compareSource || (isSameList && state.activeListState.compareSource),
      selectedGenre: isSameList ? state.activeListState.selectedGenre : 'ALL',
      boardSearch: isSameList ? state.activeListState.boardSearch || '' : '',
      spoilerFreeMode: Boolean(isSpoilerFreeTemplate && data.items.length > 0)
    };
    renderListBoard();

    if (autoCompareTargetId && state.activeListState.items.length > 0 && !state.activeListState.spoilerFreeMode) {
      openCompareModal(autoCompareTargetId);
    }
  } catch (err) {
    if (window.location.href !== url) return;
    setPageMetadata();
    appEl.innerHTML = `
      <div class="section-head">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
      </div>
      <div class="state-box">${tr('Tier list not found or private.', 'Тир-лист не найден или закрыт автором.')}</div>
    `;
  }
}

function renderCardHtml(item, isOwner) {
  const rawUrl = String(item.image_url || '');
  const cleanUrl = getCleanImageUrl(rawUrl);
  const thumbUrl = getThumbImageUrl(rawUrl);
  const contain = isItemContain(item);
  const safeTitle = escapeHtml(item.title);
  const allowHtml5Drag = isOwner && !isTouchDevice() && !state.activeListState?.spoilerFreeMode;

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
    <div class="tier-item ${contain ? 'is-landscape' : ''}" data-item-id="${item.id}" draggable="${allowHtml5Drag ? 'true' : 'false'}">
      ${media}
      <div class="tier-item__hint">${safeTitle}</div>
    </div>
  `;
}

export function renderListBoard() {
  const {
    list,
    items,
    votes,
    comments = [],
    selectedGenre,
    boardSearch = '',
    spoilerFreeMode = false
  } = state.activeListState;
  const isOwner = Boolean(state.currentUser && state.currentUser.id === list.user_id);
  const guest = isDraft(list.id);
  const canEditBoard = (guest || isOwner) && !spoilerFreeMode;
  const compareSource = canEditBoard && state.activeListState.compareSource;
  const username = list.profiles?.username || 'user';
  const author = list.profiles?.display_name || username;
  const listTiers = getListTiers(list);
  const visibility = getListVisibility(list);
  const commentsEnabled = list.allow_comments === true && !spoilerFreeMode;

  const allGenres = [...new Set(items.flatMap((i) => i.genres || []))];
  const qBoard = boardSearch.trim().toLowerCase();

  const filteredItems = items.filter((i) => {
    if (selectedGenre !== 'ALL' && !(i.genres || []).includes(selectedGenre)) return false;
    if (qBoard && !i.title.toLowerCase().includes(qBoard)) return false;
    return true;
  });

  const likesCount = votes.filter((v) => v.vote === 1).length;
  const isLiked = Boolean(state.currentUser && votes.some((v) => v.user_id === state.currentUser.id && v.vote === 1));

  const boardSizeClass =
    state.boardCardSize === 'M' ? 'tier-board--md' : state.boardCardSize === 'XL' ? 'tier-board--xl' : '';
  const poolSizeClass =
    state.boardCardSize === 'M' ? 'unranked-pool--md' : state.boardCardSize === 'XL' ? 'unranked-pool--xl' : '';

  const showFilterBar = allGenres.length > 0 || items.length >= 8;
  const genresBar = showFilterBar
    ? `<div class="filter-bar">
         ${
           allGenres.length
             ? `<div class="filter-bar__genres">
                  <button type="button" class="genre-chip ${selectedGenre === 'ALL' ? 'is-active' : ''}" data-genre="ALL">${t('allGenres')} (${items.length})</button>
                  ${allGenres
                    .map(
                      (g) =>
                        `<button type="button" class="genre-chip ${selectedGenre === g ? 'is-active' : ''}" data-genre="${escapeHtml(g)}">${escapeHtml(g)}</button>`
                    )
                    .join('')}
                </div>`
             : `<div style="font-size:13px; color:#a1a1aa;">${tr('Filter cards on board:', 'Поиск карточки на доске:')}</div>`
         }
         ${
           items.length >= 8
             ? `<div style="min-width:200px; flex:0 1 260px;">
                  <input type="search" id="boardSearchInput" class="feed-search" style="min-width:0;" value="${escapeHtml(boardSearch)}" placeholder="🔍 ${tr('Find on board...', 'Найти на доске...')}" />
                </div>`
             : ''
         }
       </div>`
    : '';

  const rowsHtml = listTiers
    .map((tierObj) => {
      const tierItems = spoilerFreeMode ? [] : filteredItems.filter((i) => i.tier === tierObj.id);
      const cardsHtml = tierItems.length
        ? tierItems.map((item) => renderCardHtml(item, canEditBoard)).join('')
        : `<div class="tier-row__empty">${spoilerFreeMode ? tr('Hidden in spoiler-free mode', 'Скрыто в режиме без спойлеров') : t('emptyTier')}</div>`;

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

  const unrankedItems = spoilerFreeMode
    ? filteredItems
    : filteredItems.filter((i) => i.tier === 'UNRANKED');
  const totalUnranked = items.filter((i) => i.tier === 'UNRANKED').length;
  // Filtering a ranked board must not turn it into a clean template.
  const clean = items.length > 0 && (spoilerFreeMode || totalUnranked === items.length);
  const poolHint = canEditBoard
    ? tr('Drag cards into tiers or launch 1v1 Duels', 'Перетащи карточки в ряды или запусти дуэли 1 на 1')
    : tr('Clean template — click "Rank Yourself" to sort cards or start 1v1 Duels',
        'Чистый шаблон — нажми „Пройти самому“, чтобы расставить карточки или запустить дуэли 1 на 1');
  const showUnrankedPool = canEditBoard || unrankedItems.length > 0;
  const unrankedHtml = showUnrankedPool
    ? `<div class="unranked-pool ${poolSizeClass}">
         ${unrankedItems.length || canEditBoard ? `<p class="pool-hint">${poolHint}</p>` : ''}
         <div class="unranked-pool__head">
           <span class="unranked-pool__title">
             ${
               spoilerFreeMode
                 ? `${tr('Spoiler-Free Pool (Ready to Rank)', 'Пул без спойлеров (готово к прохождению)')} (${unrankedItems.length})`
                 : `${tr('Unranked Pool', 'Нераспределённые карточки')} (${unrankedItems.length})`
             }
           </span>
           ${
             canEditBoard
               ? `<div class="unranked-pool__actions">
                    ${
                      totalUnranked >= 2
                        ? `<button type="button" class="btn-hud" id="duelsPoolBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(255,171,0,0.6); color:#ffab00;">
                             ⚔️ ${tr('1v1 Duels', 'Дуэли 1 на 1')}
                           </button>`
                        : ''
                    }
                    ${
                      totalUnranked > 0
                        ? `<button type="button" class="btn-hud" id="roulettePoolBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(0,229,255,0.55); color:#67e8f9;">
                             🎲 ${tr('Roulette', 'Рулетка')}
                           </button>`
                        : ''
                    }
                    <button type="button" class="btn-hud" id="quickBatchBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(204,255,0,0.45); color:#ccff00;">
                      ⚡ ${tr('Quick Add to Pool', 'Быстро накидать')}
                    </button>
                  </div>`
               : ''
           }
         </div>
         <div class="unranked-pool__items" data-tier-dropzone="UNRANKED">
           ${
             unrankedItems.length
               ? unrankedItems.map((item) => renderCardHtml(item, canEditBoard)).join('')
               : `<span class="tier-row__empty">${tr('Drop cards here or use Quick Add to collect items before ranking', 'Перетащи сюда карточки или нажми «Быстро накидать», чтобы собрать список перед оценкой')}</span>`
           }
         </div>
       </div>`
    : '';

  const spoilerFreeBannerHtml = spoilerFreeMode
    ? `<div class="onboarding-banner" style="border-color:rgba(0,229,255,0.5); background:linear-gradient(90deg, rgba(0,229,255,0.12) 0%, rgba(18,20,28,0.95) 100%);">
         <div class="onboarding-banner__content">
           <div class="onboarding-banner__title">
             <span style="color:#67e8f9;">🙈 ${tr('Spoiler-Free Template Mode', 'Режим шаблона без спойлеров')}</span>
             ${tr('Author ratings are hidden so you can rank without bias', 'Оценки автора скрыты, чтобы ты мог пройти список сам без подсказок')}
           </div>
           <div class="onboarding-banner__text">
             ${tr(
               'All titles are gathered in the bottom pool below. Clone them into your own list to start ranking!',
               'Все позиции собраны в нижнем пуле. Нажми «Начать проходить», чтобы создать свой пустой тир-лист с этими карточками.'
             )}
           </div>
         </div>
         <div class="onboarding-banner__actions">
           <button type="button" class="btn-hud" id="bannerStartBlindBtn" style="border-color:#ccff00; color:#ccff00; min-height:38px; padding:6px 14px !important;">
             🎮 ${tr('Start Ranking Mine', 'Начать проходить')}
           </button>
           <button type="button" class="btn-hud" id="revealAuthorRatingsBtn" style="min-height:38px; padding:6px 12px !important;">
             👁 ${tr('Show Author Ratings', 'Показать оценки автора')}
           </button>
         </div>
       </div>`
    : '';

  const commentsSectionHtml = commentsEnabled
    ? (() => {
        const commentsHtml = comments.length
          ? comments
              .map((c) => {
                const cUsername = c.profiles?.username || 'user';
                const cAuthor = c.profiles?.display_name || cUsername;
                const canDel = state.currentUser && (state.currentUser.id === c.user_id || isOwner);
                return `
                  <div style="padding:14px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; background:rgba(255,255,255,0.03); display:flex; justify-content:space-between; gap:12px;">
                    <div style="min-width:0; overflow-wrap:anywhere;">
                      <a href="#/u/${encodeURIComponent(cUsername)}" style="font-size:13px; font-weight:700; color:#ccff00; text-decoration:none; display:inline-block; margin-bottom:4px;">${escapeHtml(cAuthor)}</a>
                      <div style="font-size:15px; line-height:1.45;">${escapeHtml(c.body)}</div>
                    </div>
                    ${
                      canDel
                        ? `<button type="button" data-del-comment="${c.id}" style="background:none; border:none; color:#ff5c5c; font-size:16px; cursor:pointer; flex-shrink:0;">✕</button>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')
          : `<p style="opacity:0.65; font-size:15px;">${t('noComments')}</p>`;

        return `
          <section style="margin-top:36px; max-width:760px;">
            <h3 style="margin-bottom:14px; font-family:'Space Grotesk',sans-serif; font-size:18px;">${t('commentsTitle')} (${comments.length})</h3>
            ${
              state.currentUser
                ? `<form id="commentForm" class="comment-form">
                     <input type="text" name="body" required maxlength="500" placeholder="${t('commentPlaceholder')}" style="flex:1; min-width:0; padding:12px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;" />
                     <button type="submit" class="btn-hud">${t('postCommentBtn')}</button>
                   </form>`
                : `<p style="font-size:14px; opacity:0.75; margin-bottom:14px;">${t('signInToComment')}</p>`
            }
            <div style="display:flex; flex-direction:column; gap:10px;">${commentsHtml}</div>
          </section>
        `;
      })()
    : '';

  const visBadge = getVisibilityBadgeHtml(visibility, 'margin-left:6px;');
  const mobileHintText = tr(
    'Tap any card to move it to another row or view review (or hold to drag).',
    'Нажми на карточку, чтобы перенести её в другой ряд или открыть отзыв (либо зажми пальцем для перетаскивания).'
  );

  const isBoardFiltered = selectedGenre !== 'ALL' || Boolean(qBoard);

  appEl.innerHTML = `
    <div class="board-view${clean ? ' board-view--compact' : ''}">
    <div class="section-head">
      <div class="section-head__left">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        <div style="min-width:0;">
          <h1 class="section-head__title" style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
            ${escapeHtml(list.title)}${visBadge}
          </h1>
          <span class="section-head__tag">
            // ${escapeHtml(formatCategory(list.category))} ${guest ? '' : `• ${t('byAuthor')}
            <a href="#/u/${encodeURIComponent(username)}" style="color:inherit; text-decoration:underline;">${escapeHtml(author)}</a>`}
          </span>
        </div>
      </div>
      <div class="section-head__actions" style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
        <div class="size-switch">
          ${['M', 'L', 'XL']
            .map(
              (sz) =>
                `<button type="button" class="size-switch__btn ${state.boardCardSize === sz ? 'is-active' : ''}" data-card-size="${sz}">${sz}</button>`
            )
            .join('')}
        </div>
        ${compareSource ? `<button class="btn-hud" id="compareSourceBtn">🆚 ${tr('Compare with author', 'Сравнить с автором')}</button>` : ''}
        ${guest ? `
          <button class="btn-hud" data-save-draft="private">${tr('Save to profile', 'Сохранить в профиль')}</button>
          <button class="btn-hud" data-save-draft="public">${tr('Publish', 'Опубликовать')}</button>
          <button class="btn-hud" data-save-draft="unlisted">🔗 ${tr('Share link', 'Поделиться ссылкой')}</button>
        ` : `<button type="button" class="btn-hud like-btn ${isLiked ? 'is-liked' : ''}" id="likeBtn">♥ ${likesCount}</button>
        ${
          items.length && !spoilerFreeMode
            ? `<button type="button" class="btn-hud" id="compareListsBtn">🆚 ${tr('Compare', 'Сравнить')}</button>
               <button type="button" class="btn-hud" id="mergeWithThisBtn">👥 ${tr('Squad Merge', 'Сводный')}</button>
               <button type="button" class="btn-hud" id="boardStatsBtn">📊 ${tr('Stats', 'Статистика')}</button>`
            : ''
        }
        <button type="button" class="btn-hud" id="shareLinkBtn">🔗 ${tr('Share', 'Ссылка')}</button>
        ${
          items.length
            ? `<button type="button" class="btn-hud" id="shareNoSpoilerBtn" style="border-color:rgba(0,229,255,0.45); color:#67e8f9;">🙈 ${tr('Blind Link', 'Без спойлеров')}</button>`
            : ''
        }
`}
        ${!spoilerFreeMode ? `<button type="button" class="btn-hud" id="exportPngBtn">⬇ PNG</button>` : ''}
        ${
          !guest && items.length
            ? `<button type="button" class="btn-hud" id="templateListBtn" style="border-color:rgba(204,255,0,0.6); color:#ccff00;">🎮 ${tr('Rank Yourself', 'Пройти самому')}</button>`
            : ''
        }
        ${
          !guest && !spoilerFreeMode
            ? `<button type="button" class="btn-hud" id="cloneListBtn">⧉ ${tr('Copy List', 'Копировать себе')}</button>`
            : ''
        }
        ${
          guest ? `<button class="btn-hud" id="addItemBtn">${t('addItemBtn')}</button>` : canEditBoard
            ? `<button type="button" class="btn-hud" id="listSettingsBtn">⚙ ${tr('Settings', 'Настройки')}</button>
               <button type="button" class="btn-hud" id="addItemBtn">${t('addItemBtn')}</button>
               <button type="button" class="btn-hud" id="deleteListBtn" style="border-color:#ff5c5c; color:#ff5c5c;">${t('deleteListBtn')}</button>`
            : ''
        }
      </div>
    </div>

    ${guest ? `<p class="draft-note" id="draftNotice" role="status">${draftNotice()}</p>` : ''}
    ${spoilerFreeBannerHtml}
    ${canEditBoard ? `<p class="drag-hint">${isTouchDevice() ? mobileHintText : t('dragHint')}</p>` : ''}
    ${genresBar}
    <div class="tier-board ${boardSizeClass}">${rowsHtml}</div>
    ${unrankedHtml}
    ${commentsSectionHtml}
    </div>
  `;

  document.getElementById('bannerStartBlindBtn')?.addEventListener('click', () => cloneCurrentTierlist(true));
  document.getElementById('revealAuthorRatingsBtn')?.addEventListener('click', () => {
    state.activeListState.spoilerFreeMode = false;
    renderListBoard();
  });

  appEl.querySelectorAll('[data-card-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.boardCardSize = btn.dataset.cardSize;
      localStorage.setItem('tl_card_size', state.boardCardSize);
      renderListBoard();
    });
  });

  appEl.querySelectorAll('[data-genre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeListState.selectedGenre = btn.dataset.genre;
      renderListBoard();
    });
  });

  const boardSearchInp = document.getElementById('boardSearchInput');
  boardSearchInp?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart || 0;
    state.activeListState.boardSearch = e.target.value;
    renderListBoard();
    const nextInp = document.getElementById('boardSearchInput');
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(pos, pos);
    }
  });

  let blockClickAfterTouchDrag = false;
  appEl.querySelectorAll('.tier-item').forEach((card) => {
    // A CSS background would otherwise fetch every #contain image immediately.
    if (card.classList.contains('is-landscape')) {
      const img = card.querySelector('img');
      const setBackground = () => {
        card.style.setProperty('--bg-url', `url(${JSON.stringify(img.currentSrc || img.src)})`);
      };
      if (img?.naturalWidth) setBackground();
      img?.addEventListener('load', setBackground);
    }
    card.addEventListener('click', () => {
      if (blockClickAfterTouchDrag) {
        blockClickAfterTouchDrag = false;
        return;
      }
      const item = state.activeListState.items.find((i) => String(i.id) === String(card.dataset.itemId));
      if (item) openItemViewModal(item, canEditBoard);
    });
  });

  appEl.querySelectorAll('[data-save-draft]').forEach(btn => btn.addEventListener('click', () => {
    if (state.currentUser) saveDraftToProfile(list.id, btn.dataset.saveDraft);
    else openAuthModal('signin', btn.dataset.saveDraft);
  }));
  document.getElementById('compareSourceBtn')?.addEventListener('click', () => openCompareModal(compareSource));
  document.getElementById('compareListsBtn')?.addEventListener('click', () => openCompareModal());
  document.getElementById('mergeWithThisBtn')?.addEventListener('click', () => openMergeTierlistsModal(list.id));
  document.getElementById('boardStatsBtn')?.addEventListener('click', openBoardStatsModal);
  document.getElementById('shareLinkBtn')?.addEventListener('click', () =>
    copyShareUrl(getCleanListUrl(list.id))
  );
  document.getElementById('shareNoSpoilerBtn')?.addEventListener('click', () =>
    copyShareUrl(
      getNoSpoilerTemplateUrl(list.id),
      `🙈 ${tr('Spoiler-free template link copied!', 'Ссылка без спойлеров скопирована!')}`
    )
  );
  document.getElementById('exportPngBtn')?.addEventListener('click', exportBoardToPng);
  document.getElementById('templateListBtn')?.addEventListener('click', () => cloneCurrentTierlist(true));
  document.getElementById('cloneListBtn')?.addEventListener('click', () => cloneCurrentTierlist(false));
  document.getElementById('listSettingsBtn')?.addEventListener('click', openListSettingsModal);
  document.getElementById('duelsPoolBtn')?.addEventListener('click', openDuelsModal);
  document.getElementById('roulettePoolBtn')?.addEventListener('click', openRouletteModal);
  document.getElementById('quickBatchBtn')?.addEventListener('click', openQuickBatchModal);
  document.getElementById('addItemBtn')?.addEventListener('click', () => openItemEditorModal(null));
  document.getElementById('deleteListBtn')?.addEventListener('click', async () => {
    if (!confirm(t('confirmDeleteList'))) return;
    await deleteTierlist(list.id);
    window.location.hash = '#/';
  });

  if (canEditBoard && !isBoardFiltered) {
    bindDragAndDrop(() => { blockClickAfterTouchDrag = true; });
  }

  document.getElementById('likeBtn')?.addEventListener('click', async () => {
    if (!state.currentUser) {
      openAuthModal('signin');
      return;
    }
    await toggleVote({
      userId: state.currentUser.id,
      tierlistId: list.id,
      currentVote: isLiked ? 1 : 0,
      targetVote: 1
    });
    await loadAndRenderList(list.id, { isSpoilerFreeTemplate: spoilerFreeMode });
  });

  document.getElementById('commentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get('body') || '').trim();
    if (!body) return;
    await addComment({ userId: state.currentUser.id, tierlistId: list.id, body });
    await loadAndRenderList(list.id);
  });

  appEl.querySelectorAll('[data-del-comment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deleteComment(btn.dataset.delComment);
      await loadAndRenderList(list.id);
    });
  });
}
