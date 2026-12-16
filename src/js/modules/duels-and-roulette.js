import { saveItemsOrder } from '../supabase.js';
import { t } from '../i18n.js';
import { state } from './store.js';
import { escapeHtml, tr, getCleanImageUrl, getThumbImageUrl, getListTiers } from './shared.js';
import { openModal, closeModal } from './modal.js';
import { captureMoveSnapshot, notifySaveStatus } from './undo.js';
import { renderListBoard } from './board.js';

/* ---------- 🎲 РУЛЕТКА ИЗ ПУЛА (RANDOM PICK & RAPID RANK) ---------- */
export function openRouletteModal() {
  const { list } = state.activeListState;
  const listTiers = getListTiers(list);
  let autoNext = true;

  const getPool = () => state.activeListState.items.filter((i) => i.tier === 'UNRANKED');
  if (!getPool().length) return;

  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">🎲 ${tr('Pool Roulette', 'Рулетка из пула')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 14px;" id="rouletteRemainingText"></p>

    <div id="rouletteStage"></div>

    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:14px;">
      <label style="display:flex; align-items:center; gap:8px; font-size:13px; color:#d4d4d8; cursor:pointer;">
        <input type="checkbox" id="rouletteAutoNextChk" checked style="width:17px; height:17px; accent-color:#ccff00;" />
        <span>${tr('Auto-spin next card after ranking', 'Автоматически крутить следующую')}</span>
      </label>
      <div style="display:flex; gap:8px;">
        <button type="button" class="btn-hud" id="rouletteSpinBtn">🎲 ${tr('Spin Again', 'Крутить ещё')}</button>
        <button type="button" class="btn-hud" data-close-modal>${tr('Done', 'Готово')}</button>
      </div>
    </div>
  `);

  const stageEl = document.getElementById('rouletteStage');
  const remEl = document.getElementById('rouletteRemainingText');
  const autoChk = document.getElementById('rouletteAutoNextChk');
  const spinBtn = document.getElementById('rouletteSpinBtn');

  autoChk?.addEventListener('change', () => {
    autoNext = autoChk.checked;
  });

  const renderPickedCard = (picked, spinning = false) => {
    const pool = getPool();
    if (remEl) {
      remEl.textContent = `${tr('Cards left in pool:', 'Осталось карточек в пуле:')} ${pool.length}`;
    }

    const cleanUrl = getCleanImageUrl(picked.image_url);
    const thumbUrl = getThumbImageUrl(picked.image_url);
    const genresText = (picked.genres || []).slice(0, 3).join(' • ');

    stageEl.innerHTML = `
      <div class="roulette-card ${spinning ? 'is-spinning' : ''}">
        ${
          cleanUrl
            ? `<img src="${escapeHtml(thumbUrl || cleanUrl)}" alt="" class="roulette-card__poster" />`
            : `<div class="roulette-card__poster" style="display:flex; align-items:center; justify-content:center; padding:12px; font-weight:700;">${escapeHtml(picked.title)}</div>`
        }
        <div>
          <h3 class="roulette-card__title">${escapeHtml(picked.title)}</h3>
          ${genresText ? `<div style="font-size:12px; color:#ccff00; margin-top:4px;">${escapeHtml(genresText)}</div>` : ''}
        </div>
        <div class="quick-tier-bar" style="justify-content:center; width:100%; margin-bottom:0; ${spinning ? 'opacity:0.4; pointer-events:none;' : ''}">
          ${listTiers
            .map(
              (r) =>
                `<button type="button" class="quick-tier-bar__btn" data-roulette-tier="${escapeHtml(r.id)}" style="border-color:${escapeHtml(r.color)}; color:${escapeHtml(r.color)};">${escapeHtml(r.label)}</button>`
            )
            .join('')}
        </div>
      </div>
    `;

    if (spinning) return;

    stageEl.querySelectorAll('[data-roulette-tier]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const targetTier = btn.dataset.rouletteTier;
        captureMoveSnapshot();

        picked.tier = targetTier;
        const inTarget = state.activeListState.items.filter((it) => it.tier === targetTier && it.id !== picked.id);
        picked.position = inTarget.length + 1;

        const updates = state.activeListState.items
          .filter((it) => it.tier === targetTier)
          .map((it, idx) => {
            it.position = idx + 1;
            return { id: it.id, tier: targetTier, position: it.position };
          });

        renderListBoard();

        notifySaveStatus('saving');
        saveItemsOrder(updates)
          .then(() => notifySaveStatus('saved', '', true))
          .catch(() => notifySaveStatus('error'));

        const nextPool = getPool();
        if (!nextPool.length) {
          closeModal();
          notifySaveStatus('saved', `🎉 ${tr('All pool cards ranked!', 'Все карточки из пула распределены!')}`);
          return;
        }

        if (autoNext) {
          spinRoulette();
        } else {
          renderPickedCard(nextPool[0], false);
        }
      });
    });
  };

  let spinTimer = null;
  const spinRoulette = () => {
    clearInterval(spinTimer);
    const pool = getPool();
    if (!pool.length) {
      closeModal();
      return;
    }
    if (pool.length === 1) {
      renderPickedCard(pool[0], false);
      return;
    }

    let ticks = 0;
    const totalTicks = 7;
    spinTimer = setInterval(() => {
      ticks += 1;
      const randomItem = pool[Math.floor(Math.random() * pool.length)];
      if (ticks >= totalTicks) {
        clearInterval(spinTimer);
        renderPickedCard(randomItem, false);
      } else {
        renderPickedCard(randomItem, true);
      }
    }, 85);
  };

  state.activeModalCleanup = () => clearInterval(spinTimer);
  spinBtn?.addEventListener('click', spinRoulette);
  spinRoulette();
}

/* ---------- ⚔️ ДУЭЛИ 1 НА 1 (ELO PAIRWISE RANKING) ---------- */
export function openDuelsModal() {
  const { list } = state.activeListState;
  const listTiers = getListTiers(list);
  const poolItems = state.activeListState.items.filter((i) => i.tier === 'UNRANKED');

  if (poolItems.length < 2) {
    notifySaveStatus(
      'error',
      tr('Need at least 2 cards in the pool for duels!', 'Для дуэлей нужно минимум 2 карточки в пуле!')
    );
    return;
  }

  const contestants = poolItems.map((item) => ({
    item,
    rating: 1500,
    matches: 0
  }));

  const facedPairs = new Set();
  const maxUniquePairs = (contestants.length * (contestants.length - 1)) / 2;
  const targetRounds = Math.min(maxUniquePairs, Math.max(contestants.length * 2, 6), 36);
  let roundsPlayed = 0;
  let currentPair = null;

  const pairKey = (a, b) => {
    const idA = String(a.item.id);
    const idB = String(b.item.id);
    return idA < idB ? `${idA}::${idB}` : `${idB}::${idA}`;
  };

  const pickNextPair = () => {
    if (facedPairs.size >= maxUniquePairs) return null;

    // Сортируем по наименьшему числу матчей, чтобы все карточки равномерно поучаствовали
    const sorted = [...contestants].sort((a, b) => a.matches - b.matches || Math.random() - 0.5);

    for (let i = 0; i < sorted.length; i += 1) {
      const first = sorted[i];
      const candidates = sorted
        .filter((c) => c !== first && !facedPairs.has(pairKey(first, c)))
        .sort((a, b) => Math.abs(a.rating - first.rating) - Math.abs(b.rating - first.rating));

      if (candidates.length) {
        // Берём одного из топ-2 ближайших по рейтингу для интриги
        const second = candidates[Math.floor(Math.random() * Math.min(2, candidates.length))];
        return [first, second];
      }
    }
    return null;
  };

  const applyEloResult = (left, right, outcome) => {
    // outcome: 1 = left win, 0 = right win, 0.5 = draw
    const K = 48;
    const expectedLeft = 1 / (1 + 10 ** ((right.rating - left.rating) / 400));
    const expectedRight = 1 - expectedLeft;

    left.rating += K * (outcome - expectedLeft);
    right.rating += K * (1 - outcome - expectedRight);
    left.matches += 1;
    right.matches += 1;
    facedPairs.add(pairKey(left, right));
    roundsPlayed += 1;
  };

  const finishAndApplyRanking = async () => {
    captureMoveSnapshot();

    const rankedSorted = [...contestants].sort((a, b) => b.rating - a.rating);
    const total = rankedSorted.length;
    const rowsCount = listTiers.length;

    // Распределяем по рядам пропорционально (колокол: меньше в крайних, больше в середине)
    const defaultWeights = [0.15, 0.25, 0.28, 0.2, 0.12];
    const rawWeights = Array.from({ length: rowsCount }, (_, idx) => {
      if (rowsCount === 5) return defaultWeights[idx];
      return 1 / rowsCount;
    });
    const weightSum = rawWeights.reduce((acc, w) => acc + w, 0);
    const normWeights = rawWeights.map((w) => w / weightSum);

    let cumulative = 0;
    const thresholds = normWeights.map((w) => {
      cumulative += w;
      return cumulative;
    });

    const assignedTierById = new Map();
    rankedSorted.forEach((c, idx) => {
      const pct = (idx + 0.5) / total;
      let rowIdx = thresholds.findIndex((th) => pct <= th);
      if (rowIdx === -1) rowIdx = rowsCount - 1;
      assignedTierById.set(String(c.item.id), listTiers[rowIdx].id);
    });

    // Сохраняем порядок по убыванию Elo внутри каждого ряда
    const orderedIds = rankedSorted.map((c) => String(c.item.id));
    const orderRank = new Map(orderedIds.map((id, i) => [id, i]));

    state.activeListState.items.forEach((it) => {
      const newTier = assignedTierById.get(String(it.id));
      if (newTier) {
        it.tier = newTier;
      }
    });

    const updates = [];
    [...listTiers.map((r) => r.id), 'UNRANKED'].forEach((zoneId) => {
      const zoneItems = state.activeListState.items
        .filter((it) => it.tier === zoneId)
        .sort((a, b) => {
          const ra = orderRank.has(String(a.id)) ? orderRank.get(String(a.id)) : 9999 + (a.position ?? 0);
          const rb = orderRank.has(String(b.id)) ? orderRank.get(String(b.id)) : 9999 + (b.position ?? 0);
          return ra - rb;
        });

      zoneItems.forEach((it, idx) => {
        it.position = idx + 1;
        updates.push({ id: it.id, tier: zoneId, position: it.position });
      });
    });

    state.activeListState.items.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    closeModal();
    renderListBoard();

    notifySaveStatus('saving');
    try {
      await saveItemsOrder(updates);
      notifySaveStatus(
        'saved',
        `⚔️ ${tr('Pool ranked via Duels!', 'Пул распределён по итогам дуэлей!')}`,
        true
      );
    } catch (err) {
      console.error(err);
      notifySaveStatus('error');
    }
  };

  openModal(`
    <h2 class="modal__title" style="margin-bottom:4px;">⚔️ ${tr('1v1 Duels (Auto-Rank Pool)', 'Дуэли 1 на 1 (автораспределение пула)')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 12px;">
      ${tr(
        'Pick which title is better in each matchup. Elo rating will automatically sort your pool into S–D tiers.',
        'Выбирай, что круче в каждой паре. Алгоритм Elo сам расставит весь пул по рядам.'
      )}
    </p>

    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:8px; font-size:12px; color:#ccff00; font-weight:700;">
      <span id="duelRoundLabel"></span>
      <span style="color:#8e929f;">${tr('Keys: ← / → or 1 / 2', 'Клавиши: ← / → или 1 / 2')}</span>
    </div>
    <div style="height:6px; border-radius:999px; background:rgba(255,255,255,0.08); overflow:hidden; margin-bottom:16px;">
      <div id="duelProgressFill" style="height:100%; width:0%; background:#ccff00; transition:width 0.2s ease;"></div>
    </div>

    <div id="duelArena"></div>

    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-top:16px; border-top:1px solid rgba(255,255,255,0.08); padding-top:12px;">
      <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
      <button type="button" class="btn-hud" id="duelFinishEarlyBtn" style="border-color:#ccff00; color:#ccff00;">
        🏁 ${tr('Finish & Rank Now', 'Завершить и распределить')}
      </button>
    </div>
  `);

  const arenaEl = document.getElementById('duelArena');
  const roundLabelEl = document.getElementById('duelRoundLabel');
  const progressFillEl = document.getElementById('duelProgressFill');
  const finishEarlyBtn = document.getElementById('duelFinishEarlyBtn');

  const renderDuelCardHtml = (contestant, side) => {
    const it = contestant.item;
    const cleanUrl = getCleanImageUrl(it.image_url);
    const thumbUrl = getThumbImageUrl(it.image_url);
    const genresText = (it.genres || []).slice(0, 2).join(' • ');

    return `
      <button
        type="button"
        data-duel-pick="${side}"
        style="display:flex; flex-direction:column; align-items:center; text-align:center; gap:10px; padding:14px 10px; border-radius:12px; background:#12141c; border:1px solid rgba(255,255,255,0.16); color:#fff; cursor:pointer; transition:transform 0.14s ease, border-color 0.14s ease; min-width:0; width:100%;"
        onmouseover="this.style.borderColor='#ccff00'; this.style.transform='translateY(-2px)';"
        onmouseout="this.style.borderColor='rgba(255,255,255,0.16)'; this.style.transform='none';"
      >
        ${
          cleanUrl
            ? `<img src="${escapeHtml(thumbUrl || cleanUrl)}" alt="" style="width:132px; height:194px; max-width:100%; border-radius:8px; object-fit:cover; background:#07080b;" />`
            : `<div style="width:132px; height:194px; max-width:100%; border-radius:8px; background:#07080b; display:flex; align-items:center; justify-content:center; padding:8px; font-weight:700; font-size:13px;">${escapeHtml(it.title)}</div>`
        }
        <div style="min-width:0; width:100%;">
          <div style="font-size:15px; font-weight:800; line-height:1.25; overflow-wrap:anywhere;">${escapeHtml(it.title)}</div>
          ${genresText ? `<div style="font-size:11px; color:#ccff00; margin-top:4px;">${escapeHtml(genresText)}</div>` : ''}
        </div>
      </button>
    `;
  };

  const renderNextMatch = () => {
    if (roundsPlayed >= targetRounds) {
      finishAndApplyRanking();
      return;
    }

    currentPair = pickNextPair();
    if (!currentPair) {
      finishAndApplyRanking();
      return;
    }

    const [left, right] = currentPair;
    const pct = Math.min(100, Math.round((roundsPlayed / targetRounds) * 100));

    if (roundLabelEl) {
      roundLabelEl.textContent = `${tr('Duel', 'Дуэль')} ${roundsPlayed + 1} / ${targetRounds}`;
    }
    if (progressFillEl) {
      progressFillEl.style.width = `${pct}%`;
    }
    if (finishEarlyBtn) {
      finishEarlyBtn.disabled = roundsPlayed < 2;
      finishEarlyBtn.style.opacity = roundsPlayed < 2 ? '0.45' : '1';
    }

    arenaEl.innerHTML = `
      <div style="display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:stretch; gap:10px;">
        ${renderDuelCardHtml(left, 'LEFT')}
        <div style="display:flex; align-items:center; justify-content:center; font-weight:900; font-size:14px; color:#ccff00; padding:0 2px;">VS</div>
        ${renderDuelCardHtml(right, 'RIGHT')}
      </div>
      <div style="display:flex; justify-content:center; gap:10px; margin-top:12px; flex-wrap:wrap;">
        <button type="button" class="btn-hud" id="duelDrawBtn" style="min-height:36px; padding:6px 14px !important; font-size:12px !important;">
          🤝 ${tr('Draw / Equal', 'Ничья / Оба равны')}
        </button>
        <button type="button" class="btn-hud" id="duelSkipBtn" style="min-height:36px; padding:6px 14px !important; font-size:12px !important; opacity:0.8;">
          ⏭ ${tr('Skip Pair', 'Пропустить пару')}
        </button>
      </div>
    `;

    arenaEl.querySelector('[data-duel-pick="LEFT"]')?.addEventListener('click', () => {
      applyEloResult(left, right, 1);
      renderNextMatch();
    });
    arenaEl.querySelector('[data-duel-pick="RIGHT"]')?.addEventListener('click', () => {
      applyEloResult(left, right, 0);
      renderNextMatch();
    });
    document.getElementById('duelDrawBtn')?.addEventListener('click', () => {
      applyEloResult(left, right, 0.5);
      renderNextMatch();
    });
    document.getElementById('duelSkipBtn')?.addEventListener('click', () => {
      facedPairs.add(pairKey(left, right));
      renderNextMatch();
    });
  };

  const onDuelKeyDown = (e) => {
    if (!currentPair) return;
    const [left, right] = currentPair;
    if (e.key === 'ArrowLeft' || e.key === '1') {
      e.preventDefault();
      applyEloResult(left, right, 1);
      renderNextMatch();
    } else if (e.key === 'ArrowRight' || e.key === '2') {
      e.preventDefault();
      applyEloResult(left, right, 0);
      renderNextMatch();
    } else if (e.key === 'ArrowDown' || e.key === '0') {
      e.preventDefault();
      applyEloResult(left, right, 0.5);
      renderNextMatch();
    }
  };

  document.addEventListener('keydown', onDuelKeyDown);
  state.activeModalCleanup = () => document.removeEventListener('keydown', onDuelKeyDown);

  finishEarlyBtn?.addEventListener('click', () => {
    if (roundsPlayed >= 2) finishAndApplyRanking();
  });

  renderNextMatch();
}
