import { navigateList } from './router.js';
import { isDraft } from './drafts.js';
import { mountFriendPicker } from './friends.js';
import { supabase, createTierlist, extractTierlistId, fetchTierlistForCompare } from '../supabase.js';
import { t } from '../i18n.js';
import { DEFAULT_TIERS, state } from './store.js';
import { escapeHtml, tr, isTouchDevice, getListVisibility, getCleanListUrl, copyShareUrl, getCleanImageUrl, getThumbImageUrl, getListTiers, getContrastTextColor } from './shared.js';
import { openModal, closeModal } from './modal.js';
import { openAuthModal } from './auth.js';

const RECENT_COMPARES_KEY = 'tl_recent_compares';
/* ---------- ИСТОРИЯ НЕДАВНИХ СРАВНЕНИЙ В LOCALSTORAGE ---------- */
function getRecentCompares() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_COMPARES_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function saveRecentCompare(entry) {
  if (!entry?.id) return;
  const list = getRecentCompares().filter((x) => String(x.id) !== String(entry.id));
  list.unshift({
    id: String(entry.id),
    title: String(entry.title || 'Tier List'),
    author: String(entry.author || 'user')
  });
  localStorage.setItem(RECENT_COMPARES_KEY, JSON.stringify(list.slice(0, 6)));
}

/* ---------- 👥 СВОДНЫЙ ТИР-ЛИСТ КОМПАНИИ (SQUAD MERGE 2–5 СПИСКОВ) ---------- */
export function openMergeTierlistsModal(initialListId = null) {
  const addedListIds = [];
  if (initialListId) {
    addedListIds.push(String(initialListId));
  }

  let loadedListsCache = new Map();
  let onlySharedMode = true;
  let lastMergedGroups = [];

  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">👥 ${tr('Squad Merge Tier List', 'Сводный тир-лист компании')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 14px;">
      ${tr(
        'Add 2 to 5 tier list links from your friends to compute average group ratings, build a combined S–D board, and find the biggest controversies.',
        'Добавь от 2 до 5 ссылок на тир-листы друзей — сайт посчитает средний балл по каждой позиции, соберёт общий рейтинг и покажет главные споры.'
      )}
    </p>

    <div class="compare-input-row">
      <input
        type="text"
        id="mergeLinkInput"
        placeholder="${tr('Paste tier list link (https://.../list/...)', 'Вставь ссылку на тир-лист друга...')}"
        style="flex:1; min-width:0; padding:11px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.22); color:#fff;"
      />
      <button type="button" class="btn-hud" id="mergeAddBtn" style="flex-shrink:0;">
        + ${tr('Add List', 'Добавить')}
      </button>
    </div>

    <div id="mergeRecentsArea"></div>
    <div id="mergeSelectedChips" style="display:flex; flex-wrap:wrap; gap:6px; margin-top:10px;"></div>
    <div id="mergeStatusMsg" style="font-size:13px; color:#ff8a8a; margin-top:8px;"></div>
    <div id="mergeResultArea" style="margin-top:12px;"></div>
  `);

  const inputEl = document.getElementById('mergeLinkInput');
  const addBtn = document.getElementById('mergeAddBtn');
  const recentsArea = document.getElementById('mergeRecentsArea');
  const chipsArea = document.getElementById('mergeSelectedChips');
  const statusEl = document.getElementById('mergeStatusMsg');
  const resultArea = document.getElementById('mergeResultArea');

  const renderRecents = () => {
    if (!recentsArea) return;
    const recents = getRecentCompares().filter((r) => !addedListIds.includes(String(r.id)));
    if (!recents.length) {
      recentsArea.innerHTML = '';
      return;
    }
    recentsArea.innerHTML = `
      <div class="compare-recents">
        <span class="compare-recents__label">${tr('Quick add:', 'Быстро добавить:')}</span>
        ${recents
          .map(
            (r) =>
              `<button type="button" class="compare-recent-chip" data-merge-recent="${escapeHtml(r.id)}">
                 + ${escapeHtml(r.title)} (@${escapeHtml(r.author)})
               </button>`
          )
          .join('')}
      </div>
    `;

    recentsArea.querySelectorAll('[data-merge-recent]').forEach((btn) => {
      btn.addEventListener('click', () => {
        addListByRawInput(btn.dataset.mergeRecent);
      });
    });
  };

  const renderSelectedChips = () => {
    if (!chipsArea) return;
    if (!addedListIds.length) {
      chipsArea.innerHTML = `<span style="font-size:12px; color:#8e929f;">${tr('No lists added yet (need 2–5).', 'Пока не добавлено ни одного списка (нужно 2–5).')}</span>`;
      return;
    }

    chipsArea.innerHTML = addedListIds
      .map((id, idx) => {
        const cached = loadedListsCache.get(id);
        const label = cached
          ? `${cached.list.title} (@${cached.list.profiles?.username || 'user'})`
          : `${tr('List', 'Список')} #${idx + 1}`;
        return `
          <span style="display:inline-flex; align-items:center; gap:6px; padding:5px 10px; border-radius:999px; font-size:12px; font-weight:700; background:rgba(204,255,0,0.1); border:1px solid rgba(204,255,0,0.38); color:#ccff00;">
            <span>${idx + 1}. ${escapeHtml(label)}</span>
            <button type="button" data-remove-merge="${escapeHtml(id)}" style="background:none; border:none; color:#ff758f; cursor:pointer; font-weight:800; padding:0 2px;">✕</button>
          </span>
        `;
      })
      .join('');

    chipsArea.querySelectorAll('[data-remove-merge]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const remId = btn.dataset.removeMerge;
        const idx = addedListIds.indexOf(remId);
        if (idx !== -1) addedListIds.splice(idx, 1);
        renderSelectedChips();
        renderRecents();
        recomputeMergedBoard();
      });
    });
  };

  const addListByRawInput = async (raw) => {
    statusEl.textContent = '';
    const extracted = extractTierlistId(raw);
    if (!extracted) {
      statusEl.textContent = tr(
        'Could not recognize tier list link or ID.',
        'Не удалось распознать ссылку на тир-лист.'
      );
      return;
    }
    if (addedListIds.includes(extracted)) {
      statusEl.textContent = tr('This tier list is already added.', 'Этот тир-лист уже добавлен в список.');
      if (inputEl) inputEl.value = '';
      return;
    }
    if (addedListIds.length >= 5) {
      statusEl.textContent = tr('Maximum 5 tier lists can be merged at once.', 'Можно объединить максимум 5 тир-листов за раз.');
      return;
    }

    if (inputEl) inputEl.value = '';
    addedListIds.push(extracted);
    renderSelectedChips();
    renderRecents();
    await recomputeMergedBoard();
  };

  const recomputeMergedBoard = async () => {
    if (addedListIds.length < 2) {
      lastMergedGroups = [];
      resultArea.innerHTML = `<div class="state-box" style="padding:18px;">
        ${tr('Add at least 2 tier lists to calculate the group ranking.', 'Добавь минимум 2 тир-листа, чтобы собрать сводный рейтинг.')}
      </div>`;
      return;
    }

    resultArea.innerHTML = `<div class="state-box" style="padding:20px;">${t('loading')}</div>`;

    try {
      const detailsArr = await Promise.all(
        addedListIds.map(async (id) => {
          if (loadedListsCache.has(id)) return loadedListsCache.get(id);
          const fetched = await fetchTierlistForCompare(id);
          const vis = getListVisibility(fetched.list);
          const isOwner = Boolean(state.currentUser && state.currentUser.id === fetched.list.user_id);
          if (vis === 'private' && !isOwner) {
            throw new Error(`"${fetched.list.title}" — ${tr('Private list', 'Закрытый список')}`);
          }
          loadedListsCache.set(id, fetched);
          saveRecentCompare({
            id: fetched.list.id,
            title: fetched.list.title,
            author: fetched.list.profiles?.username || fetched.list.profiles?.display_name || 'user'
          });
          return fetched;
        })
      );

      renderSelectedChips();
      renderRecents();

      const grouped = new Map();

      detailsArr.forEach(({ list, items }) => {
        const tiers = getListTiers(list);
        const author = list.profiles?.display_name || list.profiles?.username || 'user';
        const scoreMap = Object.fromEntries(
          tiers.map((r, idx) => [
            r.id,
            tiers.length > 1 ? 100 - (idx / (tiers.length - 1)) * 100 : 100
          ])
        );
        const labelMap = Object.fromEntries(tiers.map((r) => [r.id, r.label]));

        items.forEach((it) => {
          if (it.tier === 'UNRANKED') return;
          const key = it.title.trim().toLowerCase();
          if (!grouped.has(key)) {
            grouped.set(key, {
              title: it.title,
              image: getCleanImageUrl(it.image_url),
              genres: it.genres || [],
              entries: []
            });
          }
          const g = grouped.get(key);
          if (!g.image && it.image_url) g.image = getCleanImageUrl(it.image_url);
          if (!g.genres.length && (it.genres || []).length) g.genres = it.genres;

          // Не дублируем оценку от одного и того же списка
          if (!g.entries.some((e) => e.listId === list.id)) {
            g.entries.push({
              listId: list.id,
              author,
              tierLabel: labelMap[it.tier] || it.tier,
              score: scoreMap[it.tier] ?? 50
            });
          }
        });
      });

      const allItems = Array.from(grouped.values()).map((g) => {
        const scores = g.entries.map((e) => e.score);
        const avgScore = Math.round(scores.reduce((acc, s) => acc + s, 0) / scores.length);
        const spread = scores.length > 1 ? Math.round(Math.max(...scores) - Math.min(...scores)) : 0;

        let mergedTier = 'D';
        if (avgScore >= 85) mergedTier = 'S';
        else if (avgScore >= 65) mergedTier = 'A';
        else if (avgScore >= 42) mergedTier = 'B';
        else if (avgScore >= 20) mergedTier = 'C';

        return {
          ...g,
          avgScore,
          spread,
          mergedTier
        };
      });

      const sharedCount = allItems.filter((x) => x.entries.length >= 2).length;
      if (sharedCount === 0) onlySharedMode = false;

      const filtered = (onlySharedMode ? allItems.filter((x) => x.entries.length >= 2) : allItems).sort(
        (a, b) => b.avgScore - a.avgScore || b.entries.length - a.entries.length
      );

      lastMergedGroups = filtered;

      const hottestClash = [...filtered]
        .filter((x) => x.entries.length >= 2)
        .sort((a, b) => b.spread - a.spread)[0];

      const rowsHtml = DEFAULT_TIERS.map((tierObj) => {
        const rowItems = filtered.filter((x) => x.mergedTier === tierObj.id);
        const fg = getContrastTextColor(tierObj.color);

        const cardsHtml = rowItems.length
          ? rowItems
              .map((it) => {
                const breakdown = it.entries.map((e) => `${e.author}: ${e.tierLabel}`).join(' • ');
                const thumb = getThumbImageUrl(it.image);
                return `
                  <div title="${escapeHtml(it.title)} (${it.avgScore}%) — ${escapeHtml(breakdown)}" style="position:relative; width:74px; height:106px; border-radius:6px; overflow:hidden; background:#12141c; border:1px solid rgba(255,255,255,0.16); flex-shrink:0;">
                    ${
                      thumb
                        ? `<img src="${escapeHtml(thumb)}" alt="" style="width:100%; height:100%; object-fit:cover; display:block;" />`
                        : `<div style="width:100%; height:100%; display:flex; align-items:center; justify-content:center; padding:4px; font-size:10px; font-weight:700; text-align:center;">${escapeHtml(it.title)}</div>`
                    }
                    <span style="position:absolute; top:3px; right:3px; padding:1px 5px; border-radius:4px; background:rgba(7,8,11,0.86); color:#ccff00; font-size:10px; font-weight:800;">
                      ${it.avgScore}%
                    </span>
                    <div style="position:absolute; left:0; right:0; bottom:0; padding:2px 4px; background:rgba(7,8,11,0.85); font-size:9px; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                      ${escapeHtml(it.title)}
                    </div>
                  </div>
                `;
              })
              .join('')
          : `<span style="font-size:12px; color:#6e7280;">—</span>`;

        return `
          <div style="display:grid; grid-template-columns:56px minmax(0,1fr); border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="background:${tierObj.color}; color:${fg}; font-weight:900; font-size:18px; display:flex; align-items:center; justify-content:center; padding:8px;">
              ${tierObj.label}
            </div>
            <div style="display:flex; flex-wrap:wrap; gap:6px; padding:8px; min-height:74px; align-items:center; background:#0d0f15;">
              ${cardsHtml}
            </div>
          </div>
        `;
      }).join('');

      resultArea.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <div class="filter-bar__genres">
            <button type="button" class="genre-chip ${onlySharedMode ? 'is-active' : ''}" data-merge-scope="SHARED" ${sharedCount === 0 ? 'disabled' : ''}>
              🤝 ${tr('Common Only', 'Только общие')} (${sharedCount})
            </button>
            <button type="button" class="genre-chip ${!onlySharedMode ? 'is-active' : ''}" data-merge-scope="ALL">
              🌐 ${tr('All Titles', 'Все тайтлы')} (${allItems.length})
            </button>
          </div>
          <button type="button" class="btn-hud" id="saveMergedListBtn" style="min-height:36px; padding:6px 12px !important; font-size:12px !important; border-color:#ccff00; color:#ccff00;">
            💾 ${tr('Save as My Tier List', 'Сохранить себе как тир-лист')}
          </button>
        </div>

        ${
          hottestClash && hottestClash.spread >= 35
            ? `<div style="margin-bottom:10px; padding:8px 12px; border-radius:8px; background:rgba(255,92,92,0.08); border:1px solid rgba(255,92,92,0.35); font-size:12px; color:#ffd6dc;">
                 🔥 <strong>${tr('Biggest Group Clash:', 'Главный спор компании:')}</strong>
                 ${escapeHtml(hottestClash.title)} (${hottestClash.entries.map((e) => `${escapeHtml(e.author)}: ${escapeHtml(e.tierLabel)}`).join(' vs ')})
               </div>`
            : ''
        }

        <div style="border:1px solid rgba(255,255,255,0.14); border-radius:10px; overflow:hidden; max-height:46dvh; overflow-y:auto;">
          ${rowsHtml}
        </div>
      `;

      resultArea.querySelectorAll('[data-merge-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
          onlySharedMode = btn.dataset.mergeScope === 'SHARED';
          recomputeMergedBoard();
        });
      });

      document.getElementById('saveMergedListBtn')?.addEventListener('click', async (e) => {
        if (!state.currentUser) {
          openAuthModal('signin');
          return;
        }
        if (!lastMergedGroups.length) return;

        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = tr('Saving...', 'Сохраняем...');

        try {
          const firstCategory = detailsArr[0]?.list?.category || 'Games';
          const newList = await createTierlist({
            userId: state.currentUser.id,
            title: `${tr('Squad Tier List', 'Сводный тир-лист')} (${detailsArr.length})`,
            category: firstCategory
          });

          const rowsToInsert = lastMergedGroups.map((g, idx) => ({
            tierlist_id: newList.id,
            tier: g.mergedTier,
            title: g.title,
            image_url: g.image || null,
            genres: g.genres || [],
            reason: `${tr('Group Avg:', 'Средний балл компании:')} ${g.avgScore}% (${g.entries.map((x) => `${x.author}: ${x.tierLabel}`).join(', ')})`,
            position: idx + 1
          }));

          const { error } = await supabase.from('tier_items').insert(rowsToInsert);
          if (error) throw error;

          closeModal();
          navigateList(newList.id);
        } catch (err) {
          btn.disabled = false;
          statusEl.textContent = err.message;
        }
      });
    } catch (err) {
      resultArea.innerHTML = `<div class="state-box" style="padding:18px; color:#ff8a8a;">${escapeHtml(err.message)}</div>`;
    }
  };

  renderSelectedChips();
  renderRecents();
  recomputeMergedBoard();

  mountFriendPicker(inputEl, addListByRawInput);
  addBtn?.addEventListener('click', () => addListByRawInput(inputEl?.value || ''));
  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addListByRawInput(inputEl.value);
    }
  });
  inputEl?.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text');
    if (pasted && extractTierlistId(pasted)) {
      setTimeout(() => addListByRawInput(pasted), 0);
    }
  });
}

/* ---------- 📊 СТАТИСТИКА ТИР-ЛИСТА (BOARD STATS MODAL) ---------- */
export function openBoardStatsModal() {
  const { list, items } = state.activeListState;
  const listTiers = getListTiers(list);

  const rankedItems = items.filter((i) => i.tier !== 'UNRANKED');
  const unrankedCount = items.length - rankedItems.length;
  const completionPct = items.length ? Math.round((rankedItems.length / items.length) * 100) : 0;

  const topTier = listTiers[0];
  const topTierItems = topTier ? items.filter((i) => i.tier === topTier.id) : [];
  const genreCounts = {};
  topTierItems.forEach((it) => {
    (it.genres || []).forEach((g) => {
      genreCounts[g] = (genreCounts[g] || 0) + 1;
    });
  });
  const topGenres = Object.entries(genreCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  const maxRowCount = Math.max(
    1,
    ...listTiers.map((r) => items.filter((i) => i.tier === r.id).length)
  );

  const barsHtml = listTiers
    .map((r) => {
      const count = items.filter((i) => i.tier === r.id).length;
      const pctOfRanked = rankedItems.length ? Math.round((count / rankedItems.length) * 100) : 0;
      const barWidth = Math.round((count / maxRowCount) * 100);
      const fg = getContrastTextColor(r.color);

      return `
        <div class="stats-bar-row">
          <span class="stats-bar-row__tag" style="background:${escapeHtml(r.color)}; color:${fg};">${escapeHtml(r.label)}</span>
          <div class="stats-bar-row__track">
            <div class="stats-bar-row__fill" style="width:${barWidth}%; background:${escapeHtml(r.color)};"></div>
          </div>
          <span class="stats-bar-row__num">${count} (${pctOfRanked}%)</span>
        </div>
      `;
    })
    .join('');

  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">📊 ${tr('Tier List Breakdown', 'Статистика тир-листа')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 12px;">${escapeHtml(list.title)}</p>

    <div class="compare-summary">
      <div class="compare-stat-box">
        <span class="compare-stat-box__val">${rankedItems.length} / ${items.length}</span>
        <span class="compare-stat-box__lbl">${tr('Ranked', 'Оценено')} (${completionPct}%)</span>
      </div>
      <div class="compare-stat-box">
        <span class="compare-stat-box__val">${topTierItems.length}</span>
        <span class="compare-stat-box__lbl">${tr('In Top Row', 'В топе')} (${escapeHtml(topTier?.label || 'S')})</span>
      </div>
      <div class="compare-stat-box">
        <span class="compare-stat-box__val">${unrankedCount}</span>
        <span class="compare-stat-box__lbl">${tr('In Pool', 'В пуле')}</span>
      </div>
    </div>

    <div class="stats-bars">${barsHtml}</div>

    ${
      topGenres.length
        ? `<div style="margin-top:14px; padding:12px; border-radius:10px; background:rgba(204,255,0,0.05); border:1px solid rgba(204,255,0,0.25);">
             <div style="font-size:12px; font-weight:700; color:#ccff00; margin-bottom:8px; text-transform:uppercase;">
               ★ ${tr('Top Genres in Highest Tier', 'Любимые жанры в высшем ряду')} (${escapeHtml(topTier.label)})
             </div>
             <div class="modal__genres" style="margin-bottom:0;">
               ${topGenres
                 .map(([g, cnt]) => `<span class="modal__genre-tag">${escapeHtml(g)} • ${cnt}</span>`)
                 .join('')}
             </div>
           </div>`
        : ''
    }

    <div style="display:flex; justify-content:flex-end; margin-top:16px;">
      <button type="button" class="btn-hud" data-close-modal>${tr('Close', 'Закрыть')}</button>
    </div>
  `);
}

/* ---------- 🆚 СРАВНЕНИЕ ДВУХ ТИР-ЛИСТОВ ПО ССЫЛКЕ (COMPARE MODAL) ---------- */
export function openCompareModal(initialTargetId = null) {
  const { list, items } = state.activeListState;
  const initialUrl = initialTargetId ? getCleanListUrl(initialTargetId) : '';
  const local = isDraft(list.id);

  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">🆚 ${tr('Compare Tier Lists', 'Сравнение тир-листов')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 14px;">
      ${tr(
        'Paste a link to another tier list to calculate Taste Match %, biggest clashes, and exact matches.',
        'Вставь ссылку на другой тир-лист, чтобы увидеть процент совпадения вкусов, главные споры и совпадения.'
      )}
    </p>

    <div style="display:flex; flex-direction:column; gap:6px; margin-bottom:12px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
        <span style="font-size:13px; color:#ccff00; font-weight:700;">
          ${tr('Friend’s tier list link or ID:', 'Ссылка на тир-лист друга (или ID):')}
        </span>
        ${local ? '' : `<button type="button" id="copyMyListForCompareBtn" style="background:none; border:none; color:#67e8f9; font-size:12px; font-weight:700; cursor:pointer; padding:0;">
          🔗 ${tr('Copy link to this list', 'Скопировать ссылку на мой список')}
        </button>`}
      </div>

      <div class="compare-input-row">
        <input
          type="text"
          id="compareLinkInput"
          value="${escapeHtml(initialUrl)}"
          placeholder="${tr('https://.../list/xxxxxxxx-xxxx-...', 'Вставь ссылку вида https://.../list/...')}"
          style="flex:1; min-width:0; padding:11px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.22); color:#fff;"
        />
        <button type="button" class="btn-hud" id="compareSubmitBtn" style="flex-shrink:0;">
          🆚 ${tr('Compare', 'Сравнить')}
        </button>
      </div>

      <div id="compareRecentsArea"></div>
    </div>

    <div id="compareResultArea"></div>
  `);

  const inputEl = document.getElementById('compareLinkInput');
  const submitBtn = document.getElementById('compareSubmitBtn');
  const recentsArea = document.getElementById('compareRecentsArea');
  const resultArea = document.getElementById('compareResultArea');

  let filterMode = 'ALL'; // ALL | CLASH | MATCH
  let lastLoadedTargetId = null;

  document.getElementById('copyMyListForCompareBtn')?.addEventListener('click', () => {
    copyShareUrl(getCleanListUrl(list.id));
  });

  const renderRecents = () => {
    if (!recentsArea) return;
    const recents = getRecentCompares().filter((r) => String(r.id) !== String(list.id));
    if (!recents.length) {
      recentsArea.innerHTML = '';
      return;
    }

    recentsArea.innerHTML = `
      <div class="compare-recents">
        <span class="compare-recents__label">${tr('Recent:', 'Недавние:')}</span>
        ${recents
          .map(
            (r) =>
              `<button type="button" class="compare-recent-chip" data-recent-compare="${escapeHtml(r.id)}" title="${escapeHtml(r.title)} — @${escapeHtml(r.author)}">
                 ${escapeHtml(r.title)} (@${escapeHtml(r.author)})
               </button>`
          )
          .join('')}
      </div>
    `;

    recentsArea.querySelectorAll('[data-recent-compare]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const targetId = chip.dataset.recentCompare;
        if (inputEl) inputEl.value = getCleanListUrl(targetId);
        filterMode = 'ALL';
        runComparison(targetId);
      });
    });
  };

  const runComparison = async (rawInput) => {
    const targetId = extractTierlistId(rawInput);

    if (!targetId) {
      lastLoadedTargetId = null;
      resultArea.innerHTML = `<div class="state-box" style="padding:18px; color:#ff8a8a;">${tr(
        'Could not find a valid tier list link or ID. Paste the full URL from your browser.',
        'Не удалось распознать ссылку на тир-лист. Вставь полную ссылку из адресной строки.'
      )}</div>`;
      return;
    }

    if (String(targetId) === String(list.id)) {
      lastLoadedTargetId = null;
      resultArea.innerHTML = `<div class="state-box" style="padding:18px; color:#ffab00;">${tr(
        'This is the link to the currently open tier list. Paste a link to another list.',
        'Это ссылка на этот же самый тир-лист. Вставь ссылку на другой список.'
      )}</div>`;
      return;
    }

    resultArea.innerHTML = `<div class="state-box" style="padding:20px;">${t('loading')}</div>`;

    try {
      const targetDetails = await fetchTierlistForCompare(targetId);
      const targetVis = getListVisibility(targetDetails.list);
      const isTargetOwner = Boolean(state.currentUser && state.currentUser.id === targetDetails.list.user_id);

      if (targetVis === 'private' && !isTargetOwner) {
        lastLoadedTargetId = null;
        resultArea.innerHTML = `<div class="state-box" style="padding:18px; color:#ff8a8a;">🔒 ${tr(
          'This tier list is private and cannot be compared.',
          'Этот тир-лист закрыт автором и недоступен для сравнения.'
        )}</div>`;
        return;
      }

      lastLoadedTargetId = targetId;

      const authorA = list.profiles?.display_name || list.profiles?.username || tr('List 1', 'Список 1');
      const authorB =
        targetDetails.list.profiles?.display_name ||
        targetDetails.list.profiles?.username ||
        tr('List 2', 'Список 2');

      saveRecentCompare({
        id: targetDetails.list.id,
        title: targetDetails.list.title,
        author: targetDetails.list.profiles?.username || authorB
      });
      renderRecents();

      const tiersA = getListTiers(list);
      const tiersB = getListTiers(targetDetails.list);

      const scoreMapA = Object.fromEntries(
        tiersA.map((r, idx) => [r.id, tiersA.length > 1 ? 100 - (idx / (tiersA.length - 1)) * 100 : 100])
      );
      const scoreMapB = Object.fromEntries(
        tiersB.map((r, idx) => [r.id, tiersB.length > 1 ? 100 - (idx / (tiersB.length - 1)) * 100 : 100])
      );

      const mapB = new Map();
      targetDetails.items.forEach((it) => {
        const key = it.title.trim().toLowerCase();
        if (!mapB.has(key)) mapB.set(key, it);
      });

      const shared = [];
      items.forEach((itemA) => {
        const key = itemA.title.trim().toLowerCase();
        const itemB = mapB.get(key);
        if (!itemB) return;

        const tObjA = tiersA.find((r) => r.id === itemA.tier);
        const tObjB = tiersB.find((r) => r.id === itemB.tier);

        const bothRanked = itemA.tier !== 'UNRANKED' && itemB.tier !== 'UNRANKED';
        const diff = bothRanked
          ? Math.abs((scoreMapA[itemA.tier] ?? 50) - (scoreMapB[itemB.tier] ?? 50))
          : null;

        shared.push({
          title: itemA.title,
          image: getThumbImageUrl(itemA.image_url || itemB.image_url),
          tierA: tObjA ? tObjA.label : tr('Pool', 'Пул'),
          colorA: tObjA ? tObjA.color : '#525666',
          tierB: tObjB ? tObjB.label : tr('Pool', 'Пул'),
          colorB: tObjB ? tObjB.color : '#525666',
          bothRanked,
          diff
        });
      });

      const shareCompareUrl = `${getCleanListUrl(list.id)}?compare=${targetDetails.list.id}`;

      const targetBannerHtml = `
        <div class="compare-target-bar">
          <div class="compare-target-bar__info">
            ${tr('Comparing with:', 'Сравнение с:')}
            <strong>${escapeHtml(targetDetails.list.title)}</strong>
            <span style="color:#a1a1aa;">— @${escapeHtml(authorB)}</span>
          </div>
          ${local ? '' : `<button type="button" class="btn-hud" id="shareCompareResultBtn" style="min-height:32px; padding:4px 10px !important; font-size:12px !important;">
            🔗 ${tr('Share Result', 'Ссылка на сравнение')}
          </button>`}
        </div>
      `;

      if (!shared.length) {
        resultArea.innerHTML = `
          ${targetBannerHtml}
          <div class="state-box" style="padding:20px; margin-top:12px;">${tr(
            'These two tier lists have no common titles yet.',
            'У этих двух тир-листов пока нет общих названий.'
          )}</div>
        `;
        document.getElementById('shareCompareResultBtn')?.addEventListener('click', () =>
          copyShareUrl(shareCompareUrl)
        );
        return;
      }

      const rankedPairs = shared.filter((s) => s.bothRanked);
      const avgDiff = rankedPairs.length
        ? rankedPairs.reduce((acc, s) => acc + s.diff, 0) / rankedPairs.length
        : 0;
      const tasteMatchPct = rankedPairs.length ? Math.max(0, Math.round(100 - avgDiff)) : 0;
      const clashesCount = rankedPairs.filter((s) => s.diff >= 45).length;
      const matchesCount = rankedPairs.filter((s) => s.diff <= 15).length;

      const renderFilteredRows = () => {
        let rows = shared;
        if (filterMode === 'CLASH') {
          rows = shared.filter((s) => s.bothRanked && s.diff >= 45).sort((a, b) => b.diff - a.diff);
        } else if (filterMode === 'MATCH') {
          rows = shared.filter((s) => s.bothRanked && s.diff <= 15);
        }

        const listRowsHtml = rows.length
          ? rows
              .map((r) => {
                const isClash = r.bothRanked && r.diff >= 45;
                const isMatch = r.bothRanked && r.diff <= 15;
                const rowClass = isClash ? 'compare-row--clash' : isMatch ? 'compare-row--match' : '';
                return `
                  <div class="compare-row ${rowClass}">
                    ${
                      r.image
                        ? `<img src="${escapeHtml(r.image)}" alt="" class="compare-row__img" />`
                        : `<div class="compare-row__img"></div>`
                    }
                    <div style="min-width:0;">
                      <div class="compare-row__title">${escapeHtml(r.title)}</div>
                      <div class="compare-row__sub">
                        ${isClash ? `🔥 ${tr('Big disagreement', 'Жёсткий спор')}` : isMatch ? `🤝 ${tr('Agreed', 'Совпали')}` : `${escapeHtml(authorA)} vs ${escapeHtml(authorB)}`}
                      </div>
                    </div>
                    <div class="compare-row__badges">
                      <span class="compare-row__pill" title="${escapeHtml(authorA)}" style="background:${escapeHtml(r.colorA)}; color:${getContrastTextColor(r.colorA)};">${escapeHtml(r.tierA)}</span>
                      <span style="font-size:11px; color:#8e929f;">vs</span>
                      <span class="compare-row__pill" title="${escapeHtml(authorB)}" style="background:${escapeHtml(r.colorB)}; color:${getContrastTextColor(r.colorB)};">${escapeHtml(r.tierB)}</span>
                    </div>
                  </div>
                `;
              })
              .join('')
          : `<div style="text-align:center; padding:18px; color:#8e929f; font-size:13px;">${tr('No items in this filter.', 'В этом фильтре пусто.')}</div>`;

        resultArea.innerHTML = `
          ${targetBannerHtml}
          <div class="compare-summary">
            <div class="compare-stat-box">
              <span class="compare-stat-box__val">${rankedPairs.length ? `${tasteMatchPct}%` : '—'}</span>
              <span class="compare-stat-box__lbl">${tr('Taste Match', 'Совпадение вкусов')}</span>
            </div>
            <div class="compare-stat-box">
              <span class="compare-stat-box__val" style="color:#ff758f;">${clashesCount}</span>
              <span class="compare-stat-box__lbl">🔥 ${tr('Big Clashes', 'Споров')}</span>
            </div>
            <div class="compare-stat-box">
              <span class="compare-stat-box__val" style="color:#69f0ae;">${matchesCount}</span>
              <span class="compare-stat-box__lbl">🤝 ${tr('Agreed', 'Совпадений')}</span>
            </div>
          </div>

          <div class="filter-bar__genres" style="margin-bottom:10px;">
            <button type="button" class="genre-chip ${filterMode === 'ALL' ? 'is-active' : ''}" data-cmp-filter="ALL">${tr('All Shared', 'Все общие')} (${shared.length})</button>
            <button type="button" class="genre-chip ${filterMode === 'CLASH' ? 'is-active' : ''}" data-cmp-filter="CLASH">🔥 ${tr('Clashes', 'Споры')} (${clashesCount})</button>
            <button type="button" class="genre-chip ${filterMode === 'MATCH' ? 'is-active' : ''}" data-cmp-filter="MATCH">🤝 ${tr('Agreed', 'Совпали')} (${matchesCount})</button>
          </div>

          <div class="compare-list">${listRowsHtml}</div>
        `;

        document.getElementById('shareCompareResultBtn')?.addEventListener('click', () =>
          copyShareUrl(shareCompareUrl)
        );

        resultArea.querySelectorAll('[data-cmp-filter]').forEach((btn) => {
          btn.addEventListener('click', () => {
            filterMode = btn.dataset.cmpFilter;
            renderFilteredRows();
          });
        });
      };

      renderFilteredRows();
    } catch (err) {
      lastLoadedTargetId = null;
      resultArea.innerHTML = `<div class="state-box" style="padding:18px; color:#ff8a8a;">${tr(
        'Tier list not found or closed by its author.',
        'Тир-лист не найден или закрыт автором.'
      )}</div>`;
    }
  };

  renderRecents();

  submitBtn?.addEventListener('click', () => {
    filterMode = 'ALL';
    runComparison(inputEl?.value || '');
  });

  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      filterMode = 'ALL';
      runComparison(inputEl.value);
    }
  });

  inputEl?.addEventListener('paste', (e) => {
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;
    const extracted = extractTierlistId(pasted);
    if (extracted && extracted !== lastLoadedTargetId) {
      setTimeout(() => {
        filterMode = 'ALL';
        runComparison(pasted);
      }, 0);
    }
  });

  inputEl?.addEventListener('input', () => {
    const extracted = extractTierlistId(inputEl.value);
    if (extracted && extracted !== lastLoadedTargetId) {
      filterMode = 'ALL';
      runComparison(inputEl.value);
    }
  });

  mountFriendPicker(inputEl, id => {
    inputEl.value = getCleanListUrl(id);
    runComparison(id);
  });
  if (initialTargetId) {
    runComparison(initialTargetId);
  } else if (!isTouchDevice()) {
    inputEl?.focus();
  }
}
