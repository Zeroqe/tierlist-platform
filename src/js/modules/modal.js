import { modalEl, modalContentEl, state } from './store.js';

export function openModal(html) {
  if (typeof state.activeModalCleanup === 'function') {
    state.activeModalCleanup();
    state.activeModalCleanup = null;
  }
  modalContentEl.innerHTML = html;
  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

export function closeModal() {
  if (typeof state.activeModalCleanup === 'function') {
    state.activeModalCleanup();
    state.activeModalCleanup = null;
  }
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}
