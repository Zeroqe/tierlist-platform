import { navigateList } from './router.js';
import { startDraft } from './drafts.js';
import { supabase, createTierlist, saveItemsOrder } from '../supabase.js';
import { t } from '../i18n.js';
import { EXTRA_TIER_COLORS, state } from './store.js';
import { escapeHtml, tr, getListVisibility, getCleanListUrl, copyShareUrl, getListTiers } from './shared.js';
import { openModal, closeModal } from './modal.js';
import { openAuthModal } from './auth.js';
import { loadAndRenderList } from './board.js';

/* ---------- CREATE LIST MODAL ---------- */
export function openCreateTierlistModal() {
  const guest = !state.currentUser;
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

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
      ${guest ? `<small>${tr('Try it in this browser without signing in.', 'Можно начать без входа. Черновик останется в браузере.')}</small>` : `<label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${tr('Access / Visibility', 'Доступ к тир-листу')}</span>
        <select name="visibility" style="${inputStyle}">
          <option value="public">🌐 ${tr('Public (visible to everyone in feed & profile)', 'Открытый (виден всем в общей ленте и профиле)')}</option>
          <option value="unlisted">🔗 ${tr('Link only (hidden from feed, anyone with link can open)', 'Только по ссылке (скрыт из ленты, доступен по прямой ссылке)')}</option>
          <option value="friends">👥 ${tr('Friends only', 'Только для друзей')}</option>
          <option value="private">🔒 ${tr('Private (visible only to you)', 'Закрытый (виден только тебе)')}</option>
        </select>
      </label>`}
      <div id="createError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:4px;">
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
      if (guest) {
        startDraft({ title: String(fd.get('title')).trim(), category: String(fd.get('category')) });
        closeModal();
        return;
      }
      const created = await createTierlist({
        userId: state.currentUser.id,
        title: String(fd.get('title')),
        category: String(fd.get('category')),
        visibility: String(fd.get('visibility') || 'public')
      });

      closeModal();
      navigateList(created.id);
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });
}

/* ---------- LIST SETTINGS MODAL ---------- */
export function openListSettingsModal() {
  const { list } = state.activeListState;
  const currentVisibility = getListVisibility(list);
  let draftTiers = getListTiers(list).map((tObj) => ({ ...tObj }));

  const inputStyle =
    'padding:10px 12px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${tr('Tier List Settings', 'Настройки тир-листа')}</h2>
    <form id="listSettingsForm" style="display:flex; flex-direction:column; gap:14px;">
      <div class="form-grid-title-cat">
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

      <div style="display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:13px; flex:1; min-width:200px;">
          <span>${tr('Access / Visibility', 'Доступ к тир-листу')}</span>
          <select name="visibility" style="${inputStyle}">
            <option value="public" ${currentVisibility === 'public' ? 'selected' : ''}>🌐 ${tr('Public (visible in feed & profile)', 'Открытый (виден всем в ленте и профиле)')}</option>
            <option value="unlisted" ${currentVisibility === 'unlisted' ? 'selected' : ''}>🔗 ${tr('Link only (hidden from feed, open by link)', 'Только по ссылке (скрыт из ленты, доступен по ссылке)')}</option>
            <option value="friends" ${currentVisibility === 'friends' ? 'selected' : ''}>👥 ${tr('Friends only', 'Только для друзей')}</option>
            <option value="private" ${currentVisibility === 'private' ? 'selected' : ''}>🔒 ${tr('Private (only you can view)', 'Закрытый (виден только тебе)')}</option>
          </select>
        </label>
        <button type="button" class="btn-hud" id="copySettingsLinkBtn" style="min-height:40px; padding:6px 12px !important;">
          🔗 ${tr('Copy link', 'Скопировать ссылку')}
        </button>
      </div>

      <label style="display:flex; align-items:center; gap:10px; font-size:14px; cursor:pointer;">
        <input type="checkbox" name="allow_comments" ${list.allow_comments === true ? 'checked' : ''} style="width:18px; height:18px; accent-color:#ccff00; flex-shrink:0;" />
        <span>${tr('Allow comments under this tier list', 'Разрешить комментарии под этим тир-листом')}</span>
      </label>

      <div style="border-top:1px solid rgba(255,255,255,0.1); padding-top:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
          <span style="font-size:13px; font-weight:700; color:#ccff00;">
            ${tr('Tier Rows (up to 10)', 'Ряды тиров (до 10 штук)')}
          </span>
          <button type="button" class="btn-hud" id="addTierRowBtn" style="min-height:34px; padding:4px 10px !important; font-size:12px !important;">
            + ${tr('Add Row', 'Добавить ряд')}
          </button>
        </div>
        <div id="tierRowsEditorList" style="display:flex; flex-direction:column; gap:8px; max-height:220px; overflow-y:auto; -webkit-overflow-scrolling:touch; padding-right:2px;"></div>
      </div>

      <div style="border-top:1px solid rgba(255,255,255,0.1); padding-top:12px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
        <span style="font-size:12px; color:#a1a1aa;">
          ${tr('Need to start over?', 'Хочешь пересобрать список заново?')}
        </span>
        <button type="button" class="btn-hud" id="resetAllToPoolBtn" style="min-height:34px; padding:5px 12px !important; font-size:12px !important; border-color:rgba(255,171,0,0.5); color:#ffab00;">
          ↺ ${tr('Move all cards to Pool', 'Сбросить все карточки в пул')}
        </button>
      </div>

      <div id="listSettingsError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:4px;">
        <button type="submit" class="btn-hud">${t('saveBtn')}</button>
        <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
      </div>
    </form>
  `);

  document.getElementById('copySettingsLinkBtn')?.addEventListener('click', () =>
    copyShareUrl(getCleanListUrl(list.id))
  );

  const rowsListEl = document.getElementById('tierRowsEditorList');
  const addRowBtn = document.getElementById('addTierRowBtn');

  const renderTierRowsEditor = () => {
    addRowBtn.disabled = draftTiers.length >= 10;
    rowsListEl.innerHTML = draftTiers
      .map(
        (row, idx) => `
        <div style="display:flex; align-items:center; gap:5px; background:rgba(255,255,255,0.03); padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.08);">
          <input type="color" data-row-color="${idx}" value="${escapeHtml(row.color)}" style="width:28px; height:32px; flex-shrink:0; border:none; background:none; cursor:pointer; padding:0;" />
          <input type="text" data-row-label="${idx}" value="${escapeHtml(row.label)}" maxlength="24" required style="flex:1; min-width:0; padding:6px 8px; font-size:13px; border-radius:6px; background:#12141c; border:1px solid rgba(255,255,255,0.18); color:#fff;" />
          <button type="button" data-row-up="${idx}" ${idx === 0 ? 'disabled' : ''} style="background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff; border-radius:6px; width:26px; height:32px; flex-shrink:0; cursor:pointer; padding:0;">↑</button>
          <button type="button" data-row-down="${idx}" ${idx === draftTiers.length - 1 ? 'disabled' : ''} style="background:#12141c; border:1px solid rgba(255,255,255,0.15); color:#fff; border-radius:6px; width:26px; height:32px; flex-shrink:0; cursor:pointer; padding:0;">↓</button>
          <button type="button" data-row-del="${idx}" ${draftTiers.length <= 1 ? 'disabled' : ''} style="background:none; border:1px solid rgba(255,92,92,0.4); color:#ff5c5c; border-radius:6px; width:26px; height:32px; flex-shrink:0; cursor:pointer; padding:0;">✕</button>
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

  document.getElementById('resetAllToPoolBtn')?.addEventListener('click', async () => {
    if (!confirm(tr('Move all cards to the bottom Unranked pool?', 'Перенести все карточки в нижний нераспределённый пул?'))) {
      return;
    }
    const updates = state.activeListState.items.map((it, idx) => ({
      id: it.id,
      tier: 'UNRANKED',
      position: idx + 1
    }));
    if (updates.length) {
      await saveItemsOrder(updates);
    }
    closeModal();
    await loadAndRenderList(list.id);
  });

  renderTierRowsEditor();

  document.getElementById('listSettingsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const title = String(fd.get('title')).trim();
    const category = String(fd.get('category'));
    const visibility = String(fd.get('visibility') || 'public');
    const allowComments = fd.get('allow_comments') === 'on';

    const cleanedTiers = draftTiers.map((r) => ({
      id: r.id,
      label: String(r.label || '').trim() || r.id,
      color: r.color || '#ccff00'
    }));

    const validIds = new Set(cleanedTiers.map((r) => r.id));
    const orphanedItems = state.activeListState.items.filter(
      (it) => it.tier !== 'UNRANKED' && !validIds.has(it.tier)
    );

    if (orphanedItems.length) {
      await saveItemsOrder(
        orphanedItems.map((it, idx) => ({ id: it.id, tier: 'UNRANKED', position: idx + 1 }))
      );
    }

    const { error } = await supabase
      .from('tierlists')
      .update({
        title,
        category,
        visibility,
        is_public: visibility === 'public',
        allow_comments: allowComments,
        tiers: cleanedTiers
      })
      .eq('id', list.id);

    if (error) {
      document.getElementById('listSettingsError').textContent = error.message;
      return;
    }

    closeModal();
    await loadAndRenderList(list.id);
  });
}

/* ---------- КЛОНИРОВАНИЕ ТИР-ЛИСТА (КОПИЯ ИЛИ ШАБЛОН «ПРОЙТИ САМОМУ») ---------- */
export async function cloneCurrentTierlist(asBlankTemplate = false) {
  if (!state.currentUser && asBlankTemplate && ['public', 'unlisted'].includes(getListVisibility(state.activeListState.list))) {
    const { list, items } = state.activeListState;
    try { startDraft(list, items); } catch (error) { alert(error.message); }
    return;
  }
  if (!state.currentUser) {
    openAuthModal('signin');
    return;
  }
  const { list, items } = state.activeListState;
  const triggerBtn = document.getElementById(
    asBlankTemplate ? 'templateListBtn' : 'cloneListBtn'
  ) || document.getElementById('bannerStartBlindBtn');
  const originalText = triggerBtn?.textContent || '';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = tr('Creating...', 'Создаём...');
  }

  try {
    const suffix = asBlankTemplate ? tr('My Tier List', 'Мой тир-лист') : tr('Copy', 'Копия');
    const newList = await createTierlist({
      userId: state.currentUser.id,
      title: `${list.title} (${suffix})`,
      category: list.category
    });

    await supabase
      .from('tierlists')
      .update({ tiers: getListTiers(list), allow_comments: false })
      .eq('id', newList.id);

    if (items.length) {
      const clonedItems = items.map((item, idx) => ({
        tierlist_id: newList.id,
        tier: asBlankTemplate ? 'UNRANKED' : item.tier,
        title: item.title,
        image_url: item.image_url,
        genres: item.genres || [],
        reason: asBlankTemplate ? null : item.reason,
        pros: asBlankTemplate ? null : item.pros,
        cons: asBlankTemplate ? null : item.cons,
        position: asBlankTemplate ? idx + 1 : item.position
      }));

      const { error } = await supabase.from('tier_items').insert(clonedItems);
      if (error) throw error;
    }

    const compareSource = asBlankTemplate && items.some(item => item.tier !== 'UNRANKED') ? list.id : undefined;
    navigateList(newList.id, false, { compareSource });
  } catch (err) {
    alert(err.message);
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = originalText;
    }
  }
}
