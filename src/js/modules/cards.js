import { navigateList } from './router.js';
import { t } from '../i18n.js';
import { escapeHtml, getListVisibility, getVisibilityBadgeHtml, getThumbImageUrl, getListTiers, formatCategory, getListItemsCount } from './shared.js';

/* ---------- РЕНДЕР КАРТОЧЕК СПИСКОВ С ПРЕВЬЮ ПОСТЕРОВ ---------- */
export function buildTierlistCardsHtml(lists, offset = 0) {
  return lists
    .map((list, idx) => {
      const num = String(offset + idx + 1).padStart(2, '0');
      const username = list.profiles?.username || 'user';
      const author = list.profiles?.display_name || username;
      const count = getListItemsCount(list);
      const likes = list.likes?.[0]?.count ?? (list.tierlist_votes || []).filter((v) => v.vote === 1).length;
      const likesBadge = likes > 0 ? ` • ♥ ${likes}` : '';

      const listTiers = getListTiers(list);
      const weightMap = Object.fromEntries(listTiers.map((r, i) => [r.id, i]));

      const sortedThumbs = list.previews ?? [...(list.tier_items || [])]
        .filter((i) => i.image_url)
        .sort((a, b) => (weightMap[a.tier] ?? 99) - (weightMap[b.tier] ?? 99) || (a.position ?? 0) - (b.position ?? 0))
        .slice(0, 4);

      const thumbsHtml = sortedThumbs.length
        ? `<div class="hud-card__thumbs">
             ${[0, 1, 2, 3]
               .map((slot) =>
                 sortedThumbs[slot]
                   ? `<div class="hud-card__thumb"><img src="${escapeHtml(getThumbImageUrl(sortedThumbs[slot].image_url))}" alt="" loading="lazy" decoding="async" /></div>`
                   : `<div class="hud-card__thumb hud-card__thumb--empty">•</div>`
               )
               .join('')}
           </div>`
        : '';

      const visBadge = getVisibilityBadgeHtml(getListVisibility(list));

      return `
        <div class="hud-card" data-open-list="${list.id}" style="cursor:pointer;">
          <div>
            <div class="hud-card__top">
              <span class="hud-card__num">#${num}</span>
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; justify-content:flex-end;">
                ${visBadge}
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
              • ${count} ${t('itemsCount')}${likesBadge}
            </span>
            <span class="hud-card__arrow">→</span>
          </div>
        </div>
      `;
    })
    .join('');
}

export function bindCardNavigation(container) {
  container.onclick = (event) => {
    const card = event.target.closest('[data-open-list]');
    if (!card || event.target.closest('[data-author-link]')) return;
    navigateList(card.dataset.openList);
  };
}

export function cardSkeletons(count = 6) {
  return `<div class="hud-grid" role="status" aria-label="${escapeHtml(t('loading'))}">
    ${'<div class="hud-card skeleton" aria-hidden="true"><i></i><i></i><i></i><i></i></div>'.repeat(count)}
  </div>`;
}
