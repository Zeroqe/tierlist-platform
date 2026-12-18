import { saveItemsOrder } from './drafts.js';
import { t } from '../i18n.js';
import { appEl, state } from './store.js';
import { tr } from './shared.js';
import { captureMoveSnapshot, notifySaveStatus } from './undo.js';

export function bindDragAndDrop(blockNextClick) {
  let draggedEl = null;

  const getDragAfterElement = (zone, clientX, clientY) => {
    const siblings = Array.from(zone.querySelectorAll('.tier-item:not(.is-dragging)'));
    for (const child of siblings) {
      const box = child.getBoundingClientRect();
      if (clientY < box.top - 4) {
        return child;
      }
      if (clientY >= box.top - 4 && clientY <= box.bottom + 4) {
        if (clientX < box.left + box.width / 2) {
          return child;
        }
      }
    }
    return null;
  };

  const syncBoardCountersAndEmpty = () => {
    appEl.querySelectorAll('.tier-row').forEach((rowEl) => {
      const zone = rowEl.querySelector('[data-tier-dropzone]');
      const countEl = rowEl.querySelector('.tier-row__count');
      const count = zone ? zone.querySelectorAll('.tier-item').length : 0;
      if (countEl && countEl.textContent !== String(count)) countEl.textContent = String(count);
      if (zone) {
        const emptyEl = zone.querySelector('.tier-row__empty');
        if (count === 0 && !emptyEl) {
          zone.innerHTML = `<div class="tier-row__empty">${t('emptyTier')}</div>`;
        } else if (count > 0 && emptyEl) {
          emptyEl.remove();
        }
      }
    });

    const poolEl = appEl.querySelector('.unranked-pool');
    if (poolEl) {
      const zone = poolEl.querySelector('[data-tier-dropzone]');
      const titleEl = poolEl.querySelector('.unranked-pool__title');
      const count = zone ? zone.querySelectorAll('.tier-item').length : 0;
      if (titleEl) {
        const title = `${tr('Unranked Pool', 'Нераспределённые карточки')} (${count})`;
        if (titleEl.textContent !== title) titleEl.textContent = title;
      }
      if (zone) {
        const emptyEl = zone.querySelector('.tier-row__empty');
        if (count === 0 && !emptyEl) {
          zone.innerHTML = `<span class="tier-row__empty">${tr('Drop cards here or use Quick Add to collect items before ranking', 'Перетащи сюда карточки или нажми «Быстро накидать», чтобы собрать список перед оценкой')}</span>`;
        } else if (count > 0 && emptyEl) {
          emptyEl.remove();
        }
      }
    }
  };

  const commitBoardOrder = async () => {
    syncBoardCountersAndEmpty();

    const itemMap = new Map(state.activeListState.items.map((it) => [String(it.id), it]));
    const newOrderedItems = [];
    const updates = [];

    appEl.querySelectorAll('[data-tier-dropzone]').forEach((zone) => {
      const zoneKey = zone.dataset.tierDropzone;
      const zoneCards = Array.from(zone.querySelectorAll('.tier-item'));
      zoneCards.forEach((el, idx) => {
        const it = itemMap.get(String(el.dataset.itemId));
        if (it) {
          itemMap.delete(String(it.id));
          newOrderedItems.push(it);
          if (it.tier === zoneKey && it.position === idx + 1) return;
          if (!updates.length) captureMoveSnapshot();
          it.tier = zoneKey;
          it.position = idx + 1;
          updates.push({ id: it.id, tier: zoneKey, position: it.position });
        }
      });
    });

    state.activeListState.items = newOrderedItems.concat([...itemMap.values()]);
    // Keep other empty rows compact after the first drop. Also handle
    // returning the last ranked card to the pool on an existing board.
    if (newOrderedItems.length && newOrderedItems.every(item => item.tier === 'UNRANKED')) {
      appEl.querySelector('.board-view')?.classList.add('board-view--compact');
    }

    if (updates.length) {
      notifySaveStatus('saving');
      try {
        await saveItemsOrder(updates);
        notifySaveStatus('saved', '', true);
      } catch (err) {
        console.error(err);
        notifySaveStatus('error');
      }
    }
  };

  let frame = null;
  let pending = null;
  let highlighted = null;

  function flushMove() {
    frame = null;
    if (!pending || !draggedEl?.isConnected) return;
    const { x, y, target } = pending;
    pending = null;
    const container = target || document.elementFromPoint(x, y)?.closest('.tier-row, .unranked-pool');
    const zone = container?.querySelector('[data-tier-dropzone]');
    if (!zone) return;

    const before = getDragAfterElement(zone, x, y);
    if (highlighted !== container) {
      highlighted?.classList.remove('is-drag-over');
      container.classList.add('is-drag-over');
      highlighted = container;
    }
    if (draggedEl.parentElement === zone && draggedEl.nextElementSibling === before) return;
    zone.querySelector('.tier-row__empty')?.remove();
    zone.insertBefore(draggedEl, before);
  }

  function scheduleMove(x, y, target) {
    if (!draggedEl) return;
    pending = { x, y, target };
    if (frame === null) frame = requestAnimationFrame(flushMove);
  }

  function finishDrag() {
    if (frame !== null) cancelAnimationFrame(frame);
    flushMove();
    highlighted?.classList.remove('is-drag-over');
    highlighted = null;
    const card = draggedEl;
    draggedEl = null;
    card?.classList.remove('is-dragging');
    if (card?.isConnected) return commitBoardOrder();
  }

  appEl.querySelectorAll('.tier-item').forEach((card) => {
    card.addEventListener('dragstart', (e) => {
      draggedEl = card;
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', card.dataset.itemId);
      }
      requestAnimationFrame(() => {
        if (draggedEl === card) card.classList.add('is-dragging');
      });
    });

    card.addEventListener('dragend', finishDrag);

    let holdTimer = null;
    let startX = 0;
    let startY = 0;
    let isTouchDragging = false;

    card.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];
        startX = touch.clientX;
        startY = touch.clientY;
        isTouchDragging = false;

        holdTimer = setTimeout(() => {
          isTouchDragging = true;
          blockNextClick();
          draggedEl = card;
          card.classList.add('is-dragging');
          if (navigator.vibrate) navigator.vibrate(20);
        }, 220);
      },
      { passive: true }
    );

    card.addEventListener(
      'touchmove',
      (e) => {
        const touch = e.touches[0];
        if (!touch) return;
        if (!isTouchDragging) {
          if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > 10) {
            clearTimeout(holdTimer);
          }
          return;
        }
        e.preventDefault();
        scheduleMove(touch.clientX, touch.clientY);
      },
      { passive: false }
    );

    const endTouchDrag = async () => {
      clearTimeout(holdTimer);
      if (!isTouchDragging) return;
      isTouchDragging = false;
      await finishDrag();
    };

    card.addEventListener('touchend', endTouchDrag);
    card.addEventListener('touchcancel', endTouchDrag);
  });

  appEl.querySelectorAll('.tier-row, .unranked-pool').forEach((container) => {
    const zone = container.querySelector('[data-tier-dropzone]');
    if (!zone) return;

    container.addEventListener('dragover', (e) => {
      e.preventDefault();
      scheduleMove(e.clientX, e.clientY, container);
    });

    container.addEventListener('drop', (e) => {
      e.preventDefault();
    });
  });
}
