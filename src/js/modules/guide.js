import { tr } from './shared.js';
import { openModal } from './modal.js';

/* ---------- МОДАЛКА С ИНСТРУКЦИЕЙ ---------- */
export function openHowToUseModal() {
  openModal(`
    <h2 class="modal__title" style="margin-bottom:6px;">
      📖 ${tr('Quick Guide: How to Use This Site', 'Как пользоваться сайтом: простая инструкция')}
    </h2>
    <p style="font-size:13px; color:#a1a1aa; margin:0 0 16px;">
      ${tr(
        'Everything you can do here — from creating your own tier list in 1 minute to ranking and comparing with friends.',
        'Краткая шпаргалка: как за минуту собрать свой тир-лист, пройти список друга вслепую и сравнить вкусы компании.'
      )}
    </p>

    <div class="guide-grid">
      <div class="guide-step">
        <div class="guide-step__head">
          <span class="guide-step__num">1</span>
          <span class="guide-step__title">${tr('Create & Privacy Modes', 'Создай список и выбери доступ')}</span>
        </div>
        <ul class="guide-step__list">
          <li>${tr('Click <strong>Sign In</strong> in the top-right corner and register in 10 seconds.', 'Нажми <strong>Войти</strong> в правом верхнем углу и зарегистрируйся за 10 секунд.')}</li>
          <li>${tr('Click <strong>+ Create Tier List</strong>, enter a title, and pick a category.', 'Нажми <strong>+ Создать тир-лист</strong>, введи название и выбери категорию.')}</li>
          <li>${tr('Choose visibility: <strong>Public</strong> (in feed), <strong>Link only</strong> (hidden from feed, open by link), or <strong>Private</strong> (only you).', 'Выбери доступ: <strong>Открытый</strong> (виден всем), <strong>По ссылке</strong> (скрыт из ленты, доступен по прямой ссылке) или <strong>Закрытый</strong> (только для тебя).')}</li>
        </ul>
      </div>

      <div class="guide-step">
        <div class="guide-step__head">
          <span class="guide-step__num">2</span>
          <span class="guide-step__title">${tr('Add Covers, Roulette & 1v1 Duels', 'Обложки, Рулетка и Дуэли 1 на 1')}</span>
        </div>
        <ul class="guide-step__list">
          <li><strong>⚡ ${tr('Quick Add to Pool', 'Быстро накидать')}:</strong> ${tr('click search results one by one — covers & genres fill in automatically.', 'просто кликай по результатам поиска, обложки и жанры подтянутся сами.')}</li>
          <li><strong>🎲 ${tr('Roulette', 'Рулетка')}:</strong> ${tr('spins a random card from your pool so you can rapid-fire rank your list in 1 tap.', 'вытягивает случайную карточку из пула, чтобы быстро раскидать список в 1 тап.')}</li>
          <li><strong>⚔️ ${tr('1v1 Duels', 'Дуэли 1 на 1')}:</strong> ${tr('pick the winner between two cards — Elo rating automatically sorts your entire pool into S–D tiers.', 'выбирай лучшую из двух карточек — алгоритм сам распределит весь пул по рядам.')}</li>
        </ul>
      </div>

      <div class="guide-step">
        <div class="guide-step__head">
          <span class="guide-step__num">3</span>
          <span class="guide-step__title">${tr('Rank on PC & Phone', 'Как двигать карточки (ПК и Телефон)')}</span>
        </div>
        <ul class="guide-step__list">
          <li><strong>💻 ${tr('On PC', 'На компьютере')}:</strong> ${tr('drag cards with your mouse, or open a card and press <kbd>1</kbd>–<kbd>9</kbd> to assign a row.', 'перетаскивай карточки мышкой или открой карточку и нажми <kbd>1</kbd>–<kbd>9</kbd> на клавиатуре.')}</li>
          <li><strong>📱 ${tr('On Phone', 'На телефоне')}:</strong> ${tr('tap a card and hit the row button (<kbd>S</kbd>, <kbd>A</kbd>, <kbd>B</kbd>...) inside the popup — or hold for 0.2s and drag.', 'нажми на карточку и выбери нужный ряд (<kbd>S</kbd>, <kbd>A</kbd>, <kbd>B</kbd>...) в окне, либо зажми пальцем на 0.2с и перетащи.')}</li>
          <li><strong>↩ ${tr('Undo', 'Отмена хода')}:</strong> ${tr('made a misclick? Hit <strong>Undo</strong> in the bottom-right toast within 4 seconds.', 'случайно кинул не туда? Нажми <strong>Отменить</strong> в уведомлении в правом нижнем углу.')}</li>
        </ul>
      </div>

      <div class="guide-step">
        <div class="guide-step__head">
          <span class="guide-step__num">4</span>
          <span class="guide-step__title">${tr('Custom Rows & Liked Lists', 'Свои ряды и Понравившиеся')}</span>
        </div>
        <ul class="guide-step__list">
          <li>${tr('Click <strong>⚙ Settings</strong> inside your list to rename rows, change colors, or add up to 10 rows.', 'Нажми <strong>⚙ Настройки</strong> внутри своего списка, чтобы переименовать ряды, сменить цвета или добавить до 10 рядов.')}</li>
          <li>${tr('Like any friend’s list with <strong>♥</strong> to save it in the <strong>Liked</strong> tab of your profile (even unlisted ones).', 'Ставь <strong>♥</strong> спискам друзей — они сохранятся во вкладке <strong>Понравившиеся</strong> в профиле (даже скрытые по ссылке).')}</li>
        </ul>
      </div>

      <div class="guide-step guide-step--wide">
        <div class="guide-step__head">
          <span class="guide-step__num">5</span>
          <span class="guide-step__title">${tr('Blind Template, Compare & Squad Merge', 'Шаблон без спойлеров, Сравнение и Сводный тир-лист')}</span>
        </div>
        <ul class="guide-step__list">
          <li><strong>🙈 ${tr('Spoiler-Free Link', 'Ссылка без спойлеров')}:</strong> ${tr('send a friend a link where your ratings are hidden until they rank the list themselves.', 'скинь другу ссылку, где твои оценки скрыты, чтобы он прошёл список вслепую.')}</li>
          <li><strong>🆚 ${tr('Compare by Link', 'Сравнить по ссылке')}:</strong> ${tr('paste a friend’s link to see your <strong>Taste Match %</strong>, biggest clashes, and exact matches.', 'вставь ссылку друга и сразу увидишь <strong>% совпадения вкусов</strong>, главные споры и совпадения.')}</li>
          <li><strong>👥 ${tr('Squad Merge', 'Сводный тир-лист')}:</strong> ${tr('combine 2–5 links from friends to generate an average group tier list and find the biggest group controversies.', 'объедини 2–5 ссылок друзей в общий рейтинг компании с расчётом среднего балла.')}</li>
        </ul>
      </div>
    </div>

    <div style="display:flex; justify-content:flex-end; margin-top:16px;">
      <button type="button" class="btn-hud" data-close-modal style="border-color:#ccff00; color:#ccff00;">
        ${tr('Got it!', 'Понятно, погнали')}
      </button>
    </div>
  `);
}
