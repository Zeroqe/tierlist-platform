import { fetchTierlistDetails, upsertTierItem, deleteTierItem } from '../supabase.js';
import { t } from '../i18n.js';
import { searchMedia } from '../mediaSearch.js';
import { state } from './store.js';
import { escapeHtml, tr, isTouchDevice, isItemContain, getCleanImageUrl, applyImageFitTag, getListTiers } from './shared.js';
import { openModal, closeModal } from './modal.js';
import { loadAndRenderList, renderListBoard } from './board.js';

/* ---------- СЖАТИЕ КАРТИНКИ ИЗ БУФЕРА ОБМЕНА (CTRL+V) ИЛИ ФАЙЛА ---------- */
function compressImageFileToDataUrl(file, maxSide = 480, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let w = img.naturalWidth || 300;
        let h = img.naturalHeight || 450;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const webp = canvas.toDataURL('image/webp', quality);
        if (webp.startsWith('data:image/webp')) {
          resolve(webp);
        } else {
          resolve(canvas.toDataURL('image/jpeg', quality));
        }
      };
      img.onerror = () => reject(new Error(tr('Failed to read image', 'Не удалось прочитать картинку')));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error(tr('Failed to read file', 'Не удалось прочитать файл')));
    reader.readAsDataURL(file);
  });
}

/* ---------- БЫСТРОЕ МАССОВОЕ НАКИДЫВАНИЕ В ПУЛ (QUICK BATCH ADD) ---------- */
export function openQuickBatchModal() {
  const { list, items } = state.activeListState;
  const defaultSearchSource = ['Games', 'Movies', 'TV Series'].includes(list.category)
    ? list.category
    : 'Games';

  let addedCounter = 0;

  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">⚡ ${tr('Quick Add to Unranked Pool', 'Быстро накидать в пул')}</h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 14px;">
      ${tr('Click results to add them straight to the bottom Unranked pool without closing this window.', 'Кликай по результатам поиска — они сразу улетят в нижний пул, откуда их удобно раскидать по рядам.')}
    </p>

    <div class="batch-search-bar">
      <select id="batchSource" style="padding:10px 12px; font-size:14px; font-weight:600; border-radius:8px; background:#12141c; border:1px solid rgba(204,255,0,0.4); color:#ccff00;">
        <option value="Games" ${defaultSearchSource === 'Games' ? 'selected' : ''}>${t('catGames')}</option>
        <option value="Movies" ${defaultSearchSource === 'Movies' ? 'selected' : ''}>${t('catMovies')}</option>
        <option value="TV Series" ${defaultSearchSource === 'TV Series' ? 'selected' : ''}>${t('catSeries')}</option>
      </select>
      <input type="text" id="batchQuery" placeholder="${tr('Search game, movie or series...', 'Поиск игры, фильма или сериала...')}" style="flex:1; min-width:0; padding:10px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;" />
      <button type="button" class="btn-hud" id="batchSearchBtn">${tr('Search', 'Найти')}</button>
    </div>

    <div id="batchStatus" style="font-size:13px; color:#ccff00; min-height:20px; margin-bottom:10px;"></div>
    <div id="batchResults" class="media-results-grid"></div>
  `);

  const qInput = document.getElementById('batchQuery');
  const srcSelect = document.getElementById('batchSource');
  const resultsEl = document.getElementById('batchResults');
  const statusEl = document.getElementById('batchStatus');

  if (!isTouchDevice()) {
    qInput?.focus();
  }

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
        <button type="button" data-batch-pick="${idx}" style="display:flex; flex-direction:column; gap:6px; padding:8px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.16); color:#fff; cursor:pointer; text-align:left; transition:border-color 0.15s; min-width:0;">
          <img src="${escapeHtml(item.image_url)}" alt="" style="width:100%; aspect-ratio:2/3; object-fit:cover; border-radius:5px;" onerror="if(this.dataset.fb && this.src!==this.dataset.fb){this.src=this.dataset.fb;}else{this.style.display='none';}" data-fb="${escapeHtml(item.fallback_url || '')}" />
          <span style="font-size:12px; font-weight:700; line-height:1.25; overflow-wrap:anywhere;">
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
          state.activeListState.items = fresh.items;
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

/* ---------- ADD / EDIT SINGLE ITEM MODAL (С ВСТАВКОЙ CTRL+V И ЗАГРУЗКОЙ ФАЙЛА) ---------- */
export function openItemEditorModal(existingItem = null) {
  const { list, items } = state.activeListState;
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
  const initialCleanImg = getCleanImageUrl(existingItem?.image_url || '');

  openModal(`
    <h2 class="modal__title" style="margin-bottom:16px;">${existingItem ? t('itemModalEdit') : t('itemModalAdd')}</h2>

    <div style="margin-bottom:16px; padding:12px; border-radius:10px; background:rgba(204,255,0,0.06); border:1px solid rgba(204,255,0,0.3);">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
        <span style="font-size:13px; color:#ccff00; font-weight:700;">
          ⚡ ${tr('Auto-Fill Cover & Genres', 'Автопоиск обложки и жанров')}
        </span>
        <select id="mediaSearchSource" style="padding:6px 10px; font-size:13px; font-weight:600; border-radius:6px; background:#12141c; border:1px solid rgba(204,255,0,0.4); color:#ccff00;">
          <option value="Games" ${defaultSearchSource === 'Games' ? 'selected' : ''}>${t('catGames')}</option>
          <option value="Movies" ${defaultSearchSource === 'Movies' ? 'selected' : ''}>${t('catMovies')}</option>
          <option value="TV Series" ${defaultSearchSource === 'TV Series' ? 'selected' : ''}>${t('catSeries')}</option>
        </select>
      </div>
      <div style="display:flex; gap:8px;">
        <input type="text" id="mediaSearchInput" value="${escapeHtml(existingItem?.title || '')}" placeholder="${tr('Type title (game, movie, series)...', 'Название игры, фильма или сериала...')}" style="${inputStyle}" />
        <button type="button" class="btn-hud" id="mediaSearchBtn" style="flex-shrink:0;">${tr('Search', 'Найти')}</button>
      </div>
      <div id="mediaSearchResults" class="media-results-grid" style="margin-top:10px; max-height:220px;"></div>
    </div>

    <form id="itemEditorForm" style="display:flex; flex-direction:column; gap:12px;">
      <div class="form-grid-title-tier">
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

      <div class="form-grid-img-fit">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${t('itemImageLabel')}</span>
          <input type="text" name="image_url" placeholder="https://... ${tr('or paste via Ctrl+V', 'или вставь через Ctrl+V')}" value="${escapeHtml(initialCleanImg)}" style="${inputStyle}" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
          <span>${tr('Image Fit', 'Обрезка фото')}</span>
          <select name="image_fit" style="${inputStyle}">
            <option value="cover" ${!containChecked ? 'selected' : ''}>${tr('Fill (crop)', 'Обрезать (2:3)')}</option>
            <option value="contain" ${containChecked ? 'selected' : ''}>${tr('Full (no crop)', 'Не обрезать')}</option>
          </select>
        </label>
      </div>

      <label class="paste-upload-box" id="pasteUploadZone">
        <input type="file" id="itemFileInput" accept="image/*" style="display:none;" />
        <div class="paste-upload-box__info">
          <strong>📋 ${tr('Press Ctrl+V to paste image or tap to upload file', 'Нажми Ctrl+V чтобы вставить картинку или нажми для выбора файла')}</strong>
          <span id="pasteUploadStatus">${tr('Auto-compressed to lightweight WebP', 'Автосжатие в лёгкий WebP')}</span>
        </div>
        <img id="editorCoverPreview" class="paste-upload-box__preview" src="${escapeHtml(initialCleanImg)}" alt="" style="${initialCleanImg ? '' : 'display:none;'}" />
      </label>

      <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
        <span>${t('itemGenresLabel')}</span>
        <input type="text" name="genres" placeholder="RPG, Action, Open World" value="${escapeHtml((existingItem?.genres || []).join(', '))}" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:5px; font-size:14px;">
        <span>${t('itemReasonLabel')}</span>
        <textarea name="reason" rows="2" style="${inputStyle}">${escapeHtml(existingItem?.reason || '')}</textarea>
      </label>
      <div class="form-grid-2col">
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
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; margin-top:6px; gap:10px;">
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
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
  const fileInput = document.getElementById('itemFileInput');
  const previewImg = document.getElementById('editorCoverPreview');
  const uploadStatusEl = document.getElementById('pasteUploadStatus');

  const updateEditorPreview = (src) => {
    if (!previewImg) return;
    if (src) {
      previewImg.src = src;
      previewImg.style.display = 'block';
    } else {
      previewImg.style.display = 'none';
    }
  };

  const handleLocalImageFile = async (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    if (uploadStatusEl) {
      uploadStatusEl.textContent = `⏳ ${tr('Compressing image...', 'Сжимаем картинку...')}`;
    }
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file);
      formEl.elements.image_url.value = compressedDataUrl;
      updateEditorPreview(compressedDataUrl);
      if (uploadStatusEl) {
        const kb = Math.round((compressedDataUrl.length * 3) / 4 / 1024);
        uploadStatusEl.textContent = `✓ ${tr('Image ready', 'Картинка готова')} (~${kb} KB)`;
      }
    } catch (err) {
      if (uploadStatusEl) uploadStatusEl.textContent = err.message;
    }
  };

  const onModalPaste = (e) => {
    const clipboardItems = e.clipboardData?.items;
    if (!clipboardItems) return;
    for (const item of clipboardItems) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          handleLocalImageFile(file);
          return;
        }
      }
    }
  };

  document.addEventListener('paste', onModalPaste);
  state.activeModalCleanup = () => {
    document.removeEventListener('paste', onModalPaste);
  };

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleLocalImageFile(file);
  });

  formEl?.elements.image_url?.addEventListener('input', (e) => {
    if (/#contain$/i.test(e.target.value.trim())) formEl.elements.image_fit.value = 'contain';
    updateEditorPreview(getCleanImageUrl(e.target.value));
  });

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
        <button type="button" data-pick-idx="${idx}" style="display:flex; align-items:center; gap:8px; padding:8px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.16); color:#fff; cursor:pointer; text-align:left; min-width:0;">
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
        const chosenUrl = getCleanImageUrl(imgEl?.src || picked.image_url);
        formEl.elements.title.value = picked.title;
        formEl.elements.image_url.value = chosenUrl;
        updateEditorPreview(chosenUrl);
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
