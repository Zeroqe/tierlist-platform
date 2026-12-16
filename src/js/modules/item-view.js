import { upsertTierItem, saveItemsOrder } from '../supabase.js';
import { t } from '../i18n.js';
import { appEl, modalContentEl, state } from './store.js';
import { escapeHtml, tr, isItemContain, getCleanImageUrl, applyImageFitTag, getThumbImageUrl, formatCssBgVar, getListTiers, getContrastTextColor } from './shared.js';
import { openModal } from './modal.js';
import { openItemEditorModal } from './item-editor.js';
import { captureMoveSnapshot, notifySaveStatus } from './undo.js';
import { renderListBoard } from './board.js';

/* ---------- VIEW ITEM DETAILS MODAL (С УЧЁТОМ РЕЖИМА БЕЗ СПОЙЛЕРОВ) ---------- */
export function openItemViewModal(item, isOwner) {
  const spoilerFree = Boolean(state.activeListState?.spoilerFreeMode);
  const listTiers = getListTiers(state.activeListState?.list);
  const tierObj = spoilerFree ? null : listTiers.find((r) => r.id === item.tier);

  const badgeLabel = spoilerFree
    ? tr('HIDDEN RATING', 'ОЦЕНКА СКРЫТА')
    : tierObj
      ? tierObj.label
      : item.tier === 'UNRANKED'
        ? tr('UNRANKED', 'В ПУЛЕ')
        : item.tier;
  const badgeBg = spoilerFree ? '#525666' : tierObj ? tierObj.color : '#8e929f';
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

  const quickZones = [
    ...listTiers.map((r) => ({ id: r.id, label: r.label, color: r.color })),
    { id: 'UNRANKED', label: tr('Pool', 'Пул'), color: '#8e929f' }
  ];

  const quickTierSwitcherHtml =
    isOwner && !spoilerFree
      ? `<div class="quick-tier-bar">
           <span class="quick-tier-bar__label">${tr('Move to:', 'Ряд:')}</span>
           ${quickZones
             .map((z) => {
               const isCurrent = item.tier === z.id;
               const activeStyle = isCurrent
                 ? `background:${escapeHtml(z.color)}; color:${getContrastTextColor(z.color)};`
                 : '';
               return `<button type="button" class="quick-tier-bar__btn ${isCurrent ? 'is-current' : ''}" data-quick-tier="${escapeHtml(z.id)}" style="${activeStyle}">${escapeHtml(z.label)}</button>`;
             })
             .join('')}
         </div>`
      : '';

  const blocks = [];
  if (!spoilerFree) {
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
  }

  openModal(`
    <div class="modal__header">
      ${poster}
      <div class="modal__meta">
        <div class="modal__tier-badge" id="modalTierBadge" style="background:${escapeHtml(badgeBg)}; color:${badgeFg};">${escapeHtml(badgeLabel)}</div>
        <h2 class="modal__title" style="margin-bottom:10px;">${escapeHtml(item.title)}</h2>
        ${genresHtml}
        ${quickTierSwitcherHtml}
        ${
          isOwner && !spoilerFree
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
          ${
            spoilerFree
              ? `<p style="opacity:0.75; font-size:14px;">🙈 ${tr(
                  'Author review & rating are hidden in spoiler-free template mode.',
                  'Отзыв и оценка автора скрыты в режиме шаблона без спойлеров.'
                )}</p>`
              : blocks.length
                ? blocks.join('')
                : `<p style="opacity:0.65;">${t('noDetails')}</p>`
          }
        </div>
      </div>
    </div>
  `);

  const assignQuickTier = async (targetTier) => {
    if (item.tier === targetTier) return;
    captureMoveSnapshot();

    const allItems = state.activeListState.items;
    const withoutMoved = allItems.filter((it) => String(it.id) !== String(item.id));
    item.tier = targetTier;

    const targetGroup = withoutMoved.filter((it) => it.tier === targetTier);
    const otherItems = withoutMoved.filter((it) => it.tier !== targetTier);
    const nextItems = [...otherItems, ...targetGroup, item];

    const allZoneIds = [...listTiers.map((r) => r.id), 'UNRANKED'];
    const updates = [];
    allZoneIds.forEach((zId) => {
      nextItems
        .filter((it) => it.tier === zId)
        .forEach((it, idx) => {
          it.position = idx + 1;
          updates.push({ id: it.id, tier: zId, position: it.position });
        });
    });

    state.activeListState.items = nextItems;
    renderListBoard();

    const targetZoneObj = quickZones.find((z) => z.id === targetTier);
    const badgeEl = document.getElementById('modalTierBadge');
    if (badgeEl && targetZoneObj) {
      badgeEl.textContent = targetZoneObj.id === 'UNRANKED' ? tr('UNRANKED', 'В ПУЛЕ') : targetZoneObj.label;
      badgeEl.style.background = targetZoneObj.color;
      badgeEl.style.color = getContrastTextColor(targetZoneObj.color);
    }

    modalContentEl.querySelectorAll('[data-quick-tier]').forEach((b) => {
      const z = quickZones.find((x) => x.id === b.dataset.quickTier);
      const active = b.dataset.quickTier === targetTier;
      b.classList.toggle('is-current', active);
      if (active && z) {
        b.style.background = z.color;
        b.style.color = getContrastTextColor(z.color);
      } else {
        b.style.background = '#12141c';
        b.style.color = '#d4d4d8';
      }
    });

    notifySaveStatus('saving');
    try {
      await saveItemsOrder(updates);
      notifySaveStatus('saved', '', true);
    } catch (err) {
      console.error(err);
      notifySaveStatus('error');
    }
  };

  modalContentEl.querySelectorAll('[data-quick-tier]').forEach((btn) => {
    btn.addEventListener('click', () => assignQuickTier(btn.dataset.quickTier));
  });

  if (isOwner && !spoilerFree) {
    const onKeyShortcut = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      if (e.key >= '1' && e.key <= '9') {
        const idx = Number(e.key) - 1;
        if (quickZones[idx]) {
          e.preventDefault();
          assignQuickTier(quickZones[idx].id);
        }
      } else if (e.key === '0') {
        e.preventDefault();
        assignQuickTier('UNRANKED');
      }
    };
    document.addEventListener('keydown', onKeyShortcut);
    state.activeModalCleanup = () => document.removeEventListener('keydown', onKeyShortcut);
  }

  document.getElementById('editFromViewBtn')?.addEventListener('click', () => {
    openItemEditorModal(item);
  });

  document.getElementById('toggleFitViewBtn')?.addEventListener('click', async (e) => {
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

    notifySaveStatus('saving');
    try {
      await upsertTierItem({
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
      });
      notifySaveStatus('saved');
    } catch (err) {
      console.error(err);
      notifySaveStatus('error');
    }
  });
}
