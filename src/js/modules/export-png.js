import { state } from './store.js';
import { tr } from './shared.js';

/* ---------- ЭКСПОРТ ТИР-ЛИСТА В PNG ---------- */
export async function exportBoardToPng() {
  const boardEl = document.querySelector('.tier-board');
  const exportBtn = document.getElementById('exportPngBtn');
  if (!boardEl || !exportBtn) return;

  const originalText = exportBtn.textContent;
  exportBtn.disabled = true;
  exportBtn.textContent = tr('Rendering...', 'Рендерим...');

  const imgs = Array.from(boardEl.querySelectorAll('img.tier-item__img'));
  const originals = imgs.map(({ src, loading, onerror, onload }) => ({ src, loading, onerror, onload }));
  const styleBackups = [];

  try {
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            img.loading = 'eager';
            const sourceUrl = img.dataset.orig || img.src;
            if (sourceUrl.startsWith('data:')) {
              img.decode().then(resolve, resolve);
              return;
            }
            const cleanUrl = sourceUrl.replace(/^https?:\/\//, '').split('#')[0];
            const proxiedUrl = `https://wsrv.nl/?url=${encodeURIComponent(cleanUrl)}`;
            img.crossOrigin = 'anonymous';
            img.onload = resolve;
            img.onerror = resolve;
            img.src = proxiedUrl;
          })
      )
    );

    boardEl.querySelectorAll('.tier-item.is-landscape').forEach((card) => {
      const img = card.querySelector('img.tier-item__img');
      if (!img || !img.naturalWidth || !img.naturalHeight) return;

      const cardRect = card.getBoundingClientRect();
      const cw = cardRect.width || 96;
      const ch = cardRect.height || 138;
      const scale = Math.min(cw / img.naturalWidth, ch / img.naturalHeight);
      const fitW = Math.round(img.naturalWidth * scale);
      const fitH = Math.round(img.naturalHeight * scale);

      styleBackups.push({
        card,
        img,
        cardCss: card.getAttribute('style') || '',
        imgCss: img.getAttribute('style') || ''
      });

      card.style.display = 'flex';
      card.style.alignItems = 'center';
      card.style.justifyContent = 'center';
      card.style.background = '#141824';

      img.style.setProperty('width', `${fitW}px`, 'important');
      img.style.setProperty('height', `${fitH}px`, 'important');
      img.style.setProperty('object-fit', 'fill', 'important');
    });

    const { default: html2canvas } = await import('html2canvas');
    const canvas = await html2canvas(boardEl, {
      backgroundColor: '#07080b',
      useCORS: true,
      scale: 2
    });

    const link = document.createElement('a');
    const safeSlug = (state.activeListState.list.title || 'tierlist')
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, '-')
      .replace(/^-|-$/g, '');
    link.download = `${safeSlug || 'tierlist'}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  } catch (err) {
    alert(err.message);
  } finally {
    styleBackups.forEach(({ card, img, cardCss, imgCss }) => {
      if (cardCss) card.setAttribute('style', cardCss);
      else card.removeAttribute('style');
      if (imgCss) img.setAttribute('style', imgCss);
      else img.removeAttribute('style');
    });

    imgs.forEach((img, idx) => {
      img.removeAttribute('crossorigin');
      Object.assign(img, originals[idx]);
    });
    exportBtn.disabled = false;
    exportBtn.textContent = originalText;
  }
}
