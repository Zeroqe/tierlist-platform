import html2canvas from 'html2canvas';
import { getLang, setLang, t } from './i18n.js';
import { searchMedia } from './mediaSearch.js';
import {
  supabase,
  getCurrentUser,
  signInWithEmail,
  signUpWithEmail,
  signOut,
  fetchPublicTierlists,
  createTierlist,
  deleteTierlist,
  fetchTierlistDetails,
  extractTierlistId,
  fetchTierlistForCompare,
  upsertTierItem,
  deleteTierItem,
  saveItemsOrder,
  toggleVote,
  addComment,
  deleteComment
} from './supabase.js';

const LEGAL_CONTACT_EMAIL = 'tierlist.app.legal@gmail.com';
const RECENT_COMPARES_KEY = 'tl_recent_compares';

const DEFAULT_TIERS = [
  { id: 'S', label: 'S', color: '#ccff00' },
  { id: 'A', label: 'A', color: '#00e5ff' },
  { id: 'B', label: 'B', color: '#ffab00' },
  { id: 'C', label: 'C', color: '#b388ff' },
  { id: 'D', label: 'D', color: '#ff5252' }
];

const EXTRA_TIER_COLORS = [
  '#ff4081',
  '#69f0ae',
  '#40c4ff',
  '#ffd740',
  '#ff6e40',
  '#e040fb',
  '#aeea00',
  '#90a4ae'
];

const CATEGORIES = ['ALL', 'Games', 'Movies', 'TV Series', 'Other'];

const appEl = document.getElementById('app');
const headerControlsEl = document.getElementById('headerControls');
const headerSubtitleEl = document.getElementById('headerSubtitle');
const modalEl = document.getElementById('reviewModal');
const modalContentEl = document.getElementById('modalContent');

let currentUser = null;
let currentProfile = null;
let activeListState = null; // { list, items, votes, comments, selectedGenre, boardSearch, spoilerFreeMode }
let draggedItemId = null;
let boardCardSize = localStorage.getItem('tl_card_size') || 'L';
let saveToastTimer = null;
let activeModalCleanup = null;
let lastMoveSnapshot = null;

const feedState = {
  category: 'ALL',
  search: '',
  sort: 'newest'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tr(enText, ruText) {
  return getLang() === 'ru' ? ruText : enText;
}

function isTouchDevice() {
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 768;
}

function getListVisibility(list) {
  if (list?.visibility === 'public' || list?.visibility === 'unlisted' || list?.visibility === 'private') {
    return list.visibility;
  }
  return list?.is_public === false ? 'unlisted' : 'public';
}

function getVisibilityBadgeHtml(visibility, extraStyle = '') {
  const styleAttr = extraStyle ? `style="${extraStyle}"` : '';
  if (visibility === 'private') {
    return `<span class="hud-card__badge-private" ${styleAttr}>🔒 ${tr('Private', 'Закрытый')}</span>`;
  }
  if (visibility === 'unlisted') {
    return `<span class="hud-card__badge-unlisted" ${styleAttr}>🔗 ${tr('Link only', 'По ссылке')}</span>`;
  }
  return '';
}

function getCleanListUrl(listId) {
  return `${window.location.origin}${window.location.pathname}#/list/${listId}`;
}

function getNoSpoilerTemplateUrl(listId) {
  return `${getCleanListUrl(listId)}?template=1`;
}

function copyShareUrl(url = window.location.href, customMsg = '') {
  const msg = customMsg || `✓ ${tr('Link copied!', 'Ссылка скопирована!')}`;
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(url).then(() => {
      notifySaveStatus('saved', msg);
    });
  } else {
    prompt(tr('Copy link:', 'Скопируй ссылку:'), url);
  }
}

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

/* ---------- МОДАЛКА С ИНСТРУКЦИЕЙ ---------- */
function openHowToUseModal() {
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

function getSiteBrandName() {
  const host = window.location.hostname;
  if (host && host !== 'localhost' && host !== '127.0.0.1') {
    return host.replace(/^www\./i, '');
  }
  const titlePart = (document.title || '').split('|')[0].trim();
  return titlePart || 'tierlist.app';
}

/* ---------- ФУТЕР С КОПИРАЙТОМ И ПРАВИЛАМИ ---------- */
function renderFooter() {
  if (!appEl) return;
  let footerEl = document.getElementById('siteFooter');
  if (!footerEl) {
    footerEl = document.createElement('footer');
    footerEl.id = 'siteFooter';
    footerEl.className = 'site-footer';
    appEl.insertAdjacentElement('afterend', footerEl);
  }

  const year = new Date().getFullYear();
  const brand = escapeHtml(getSiteBrandName());

  footerEl.innerHTML = `
    <div class="site-footer__inner">
      <span>© ${year} ${brand}</span>
      <span class="site-footer__sep">|</span>
      <a href="#/privacy" class="site-footer__link">Privacy Policy</a>
      <span class="site-footer__sep">|</span>
      <a href="#/terms" class="site-footer__link">Terms of Use</a>
      <span class="site-footer__sep">|</span>
      <a href="#/dmca" class="site-footer__link">DMCA</a>
    </div>
  `;
}

/* ---------- ЮРИДИЧЕСКИЕ СТРАНИЦЫ (#/privacy, #/terms, #/dmca) ---------- */
function renderLegalView(docType) {
  const brand = escapeHtml(getSiteBrandName());
  const email = escapeHtml(LEGAL_CONTACT_EMAIL);

  const tabsHtml = `
    <div class="filter-bar__genres" style="margin-bottom:18px;">
      <a href="#/privacy" class="genre-chip ${docType === 'privacy' ? 'is-active' : ''}" style="text-decoration:none;">Privacy Policy</a>
      <a href="#/terms" class="genre-chip ${docType === 'terms' ? 'is-active' : ''}" style="text-decoration:none;">Terms of Use</a>
      <a href="#/dmca" class="genre-chip ${docType === 'dmca' ? 'is-active' : ''}" style="text-decoration:none;">DMCA &amp; Copyright</a>
    </div>
  `;

  let title = '';
  let contentHtml = '';

  if (docType === 'privacy') {
    title = tr('Privacy Policy', 'Политика конфиденциальности');
    contentHtml = tr(
      `
      <span class="legal-card__updated">Effective Date: 2026 • ${brand}</span>
      <p>Your privacy matters. This Privacy Policy explains what minimal information <strong>${brand}</strong> collects, how it is used, and how your data is protected.</p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li><strong>Account Data:</strong> When you create an account, we store your email address, username, and optional profile bio via Supabase Authentication.</li>
        <li><strong>User Content:</strong> Tier lists, ratings, reviews, and images you upload or link to your lists.</li>
        <li><strong>Local Preferences:</strong> We use browser <code>localStorage</code> strictly to remember your selected language (EN/RU) and card size settings. We do not use invasive advertising trackers.</li>
      </ul>

      <h2>2. How We Use &amp; Store Data</h2>
      <p>Data is used solely to operate the service, authenticate your account, and display public tier lists in the community feed. Infrastructure and security are provided by <strong>Cloudflare</strong> (CDN &amp; DDoS protection) and <strong>Supabase</strong> (database &amp; authentication).</p>

      <h2>3. Data Sharing &amp; Your Rights</h2>
      <p>We never sell, rent, or trade your personal information to third parties. You can edit or delete your tier lists at any time directly through the interface. To request complete deletion of your account, contact us at <strong>${email}</strong>.</p>
      `,
      `
      <span class="legal-card__updated">Актуально на 2026 год • ${brand}</span>
      <p>Настоящая Политика конфиденциальности описывает, какие минимальные данные собирает сервис <strong>${brand}</strong>, как они используются и защищаются.</p>

      <h2>1. Какие данные мы собираем</h2>
      <ul>
        <li><strong>Данные аккаунта:</strong> при регистрации сохраняются ваш email, никнейм и описание профиля через систему аутентификации Supabase.</li>
        <li><strong>Пользовательский контент:</strong> созданные вами тир-листы, оценки, отзывы и добавленные изображения.</li>
        <li><strong>Локальные настройки:</strong> браузерный <code>localStorage</code> используется исключительно для сохранения выбранного языка (EN/RU) и размера карточек. Мы не используем рекламные трекеры.</li>
      </ul>

      <h2>2. Хранение и защита данных</h2>
      <p>Данные используются только для работы функционала сайта, авторизации и отображения публичных списков. Защита трафика и хранение данных обеспечиваются инфраструктурой <strong>Cloudflare</strong> и <strong>Supabase</strong>.</p>

      <h2>3. Передача данных и ваши права</h2>
      <p>Мы не продаём и не передаём ваши персональные данные третьим лицам. Вы можете в любой момент редактировать или удалять свои списки в интерфейсе сайта. Для полного удаления аккаунта напишите на <strong>${email}</strong>.</p>
      `
    );
  } else if (docType === 'terms') {
    title = tr('Terms of Use', 'Условия использования и защита прав');
    contentHtml = tr(
      `
      <span class="legal-card__updated">All Rights Reserved • © 2026 ${brand}</span>
      <p>By accessing or using <strong>${brand}</strong>, you agree to be bound by these Terms of Use. If you do not agree with these terms, please discontinue use of the website.</p>

      <h2>1. Intellectual Property &amp; Anti-Copying Protection</h2>
      <p>All original source code, software architecture, UI/UX layout, visual styling, custom components, and original branding of <strong>${brand}</strong> are the exclusive intellectual property of the project author and are protected by international copyright laws.</p>
      <ul>
        <li>You may <strong>not</strong> copy, clone, mirror, redistribute, or create derivative websites based on the source code, design, or layout of this platform without prior written permission.</li>
        <li>Automated scraping, crawling, data mining, or bulk extraction of database records and user lists is strictly prohibited.</li>
      </ul>

      <h2>2. User-Generated Content &amp; Conduct</h2>
      <p>Users retain ownership of their original reviews and rankings. By publishing a public tier list, you grant <strong>${brand}</strong> a non-exclusive, royalty-free license to host and display that content on the platform. You agree not to post unlawful, abusive, defamatory, or malicious material.</p>

      <h2>3. Disclaimer of Warranties &amp; Limitation of Liability</h2>
      <p>This platform is provided on an <strong>"AS IS"</strong> and <strong>"AS AVAILABLE"</strong> basis for personal, informational, and entertainment purposes. We make no warranties regarding uninterrupted uptime and shall not be liable for any indirect damages or data loss.</p>
      `,
      `
      <span class="legal-card__updated">Все права защищены • © 2026 ${brand}</span>
      <p>Используя сайт <strong>${brand}</strong>, вы принимаете настоящие Условия использования. Если вы не согласны с ними, пожалуйста, прекратите использование сервиса.</p>

      <h2>1. Интеллектуальная собственность и запрет на копирование</h2>
      <p>Исходный код, архитектура приложения, дизайн интерфейса (UI/UX), стилизация, оригинальные элементы оформления и структура базы данных <strong>${brand}</strong> являются интеллектуальной собственностью автора проекта и охраняются законодательством об авторском праве.</p>
      <ul>
        <li><strong>Запрещено</strong> копировать, клонировать дизайн или исходный код сайта, создавать зеркала и использовать материалы платформы в коммерческих проектах без письменного разрешения автора.</li>
        <li><strong>Запрещён</strong> автоматический парсинг (scraping), массовое скачивание и извлечение данных или пользовательских подборок.</li>
      </ul>

      <h2>2. Пользовательский контент и правила поведения</h2>
      <p>Авторы списков сохраняют права на свои обзоры и подборки. Публикуя открытый тир-лист, вы предоставляете <strong>${brand}</strong> неисключительную лицензию на его отображение на сайте. Запрещается публиковать незаконный, вредоносный или оскорбительный контент.</p>

      <h2>3. Отказ от гарантий и ограничение ответственности</h2>
      <p>Сервис предоставляется по принципу <strong>«КАК ЕСТЬ» (AS IS)</strong> для личного и развлекательного использования. Администрация не гарантирует бесперебойную работу серверов и не несёт ответственности за возможные технические сбои.</p>
      `
    );
  } else {
    title = tr('DMCA & Copyright Policy', 'DMCA и авторские права на материалы');
    contentHtml = tr(
      `
      <span class="legal-card__updated">Copyright &amp; Fair Use Notice • ${brand}</span>
      <p><strong>${brand}</strong> respects the intellectual property rights of creators, game studios, film distributors, and publishers, and expects its users to do the same.</p>

      <h2>1. Third-Party Trademarks &amp; Fair Use Disclaimer</h2>
      <p>All video game titles, movie and TV series titles, cover art, promotional posters, screenshots, and logos displayed on this website are the trademarks and copyrights of their respective owners. <strong>${brand}</strong> is an independent community platform for user reviews, commentary, and ranking lists, and is not affiliated with or endorsed by any game publisher or film studio.</p>
      <p>Cover images are retrieved via public metadata APIs (such as RAWG and TMDB) or submitted by users solely for identification, review, and commentary purposes.</p>

      <h2>2. DMCA Takedown Procedure</h2>
      <p>If you are a copyright owner or authorized representative and believe that any image or material hosted on <strong>${brand}</strong> infringes your copyright, please submit a written notice containing:</p>
      <ul>
        <li>Identification of the copyrighted work claimed to have been infringed.</li>
        <li>The exact URL(s) on <strong>${brand}</strong> where the material is located.</li>
        <li>Your name, organization, and valid contact email address.</li>
        <li>A statement that you have a good-faith belief that the disputed use is not authorized by the copyright owner or the law.</li>
      </ul>

      <div class="legal-card__notice">
        <strong>Designated Copyright Contact:</strong> Send DMCA / takedown notices to <strong>${email}</strong>. Valid requests are reviewed and processed promptly.
      </div>
      `,
      `
      <span class="legal-card__updated">Уведомление об авторских правах • ${brand}</span>
      <p>Сервис <strong>${brand}</strong> уважает интеллектуальную собственность разработчиков игр, киностудий, издателей и авторов контента.</p>

      <h2>1. Дисклеймер о товарных знаках и обложках (Fair Use)</h2>
      <p>Все названия игр, фильмов, сериалов, обложки, постеры, скриншоты и логотипы, отображаемые на сайте, принадлежат их законным правообладателям. <strong>${brand}</strong> является независимой пользовательской платформой для обзоров, критики и составления рейтингов и не аффилирован с правообладателями.</p>
      <p>Обложки загружаются через публичные справочные API (RAWG, TMDB) либо добавляются пользователями исключительно в информационных и обзорных целях для идентификации произведений.</p>

      <h2>2. Порядок удаления материалов (DMCA Takedown)</h2>
      <p>Если вы являетесь правообладателем или его официальным представителем и считаете, что какой-либо материал на <strong>${brand}</strong> нарушает ваши права, направьте обращение со следующей информацией:</p>
      <ul>
        <li>Описание произведения, права на которое нарушены.</li>
        <li>Точную ссылку (URL) на страницу тир-листа на <strong>${brand}</strong>.</li>
        <li>Ваши контактные данные для обратной связи.</li>
        <li>Подтверждение того, что вы действуете от имени правообладателя.</li>
      </ul>

      <div class="legal-card__notice">
        <strong>Контакт для правообладателей (DMCA):</strong> направляйте обращения на <strong>${email}</strong>. Обоснованные запросы рассматриваются и удовлетворяются в кратчайшие сроки.
      </div>
      `
    );
  }

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        <div>
          <h1 class="section-head__title">${escapeHtml(title)}</h1>
          <span class="section-head__tag">// LEGAL &amp; COMPLIANCE</span>
        </div>
      </div>
    </div>
    ${tabsHtml}
    <article class="legal-card">${contentHtml}</article>
  `;
}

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

/* ---------- ИНДИКАТОР АВТОСОХРАНЕНИЯ + UNDO ---------- */
function captureMoveSnapshot() {
  if (!activeListState?.items) return;
  lastMoveSnapshot = activeListState.items.map((it) => ({
    id: it.id,
    tier: it.tier,
    position: it.position
  }));
}

async function performUndoLastMove() {
  if (!lastMoveSnapshot || !activeListState?.items) return;
  const snapMap = new Map(lastMoveSnapshot.map((s) => [String(s.id), s]));
  lastMoveSnapshot = null;

  activeListState.items.forEach((it) => {
    const prev = snapMap.get(String(it.id));
    if (prev) {
      it.tier = prev.tier;
      it.position = prev.position;
    }
  });

  activeListState.items.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  renderListBoard();

  const updates = activeListState.items.map((it) => ({
    id: it.id,
    tier: it.tier,
    position: it.position
  }));

  notifySaveStatus('saving');
  try {
    await saveItemsOrder(updates);
    notifySaveStatus('saved', `✓ ${tr('Undone', 'Отменено')}`);
  } catch (err) {
    console.error(err);
    notifySaveStatus('error');
  }
}

function notifySaveStatus(status, customText = '', allowUndo = false) {
  let toastEl = document.getElementById('saveStatusToast');
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'saveStatusToast';
    toastEl.className = 'save-toast';
    document.body.appendChild(toastEl);
  }

  clearTimeout(saveToastTimer);
  const showUndoBtn = allowUndo && status === 'saved' && Boolean(lastMoveSnapshot);
  toastEl.className = `save-toast is-visible save-toast--${status}${showUndoBtn ? ' has-undo' : ''}`;

  let text = customText;
  if (!text) {
    if (status === 'saving') text = `⏳ ${tr('Saving...', 'Сохранение...')}`;
    else if (status === 'saved') text = `✓ ${tr('Saved', 'Сохранено')}`;
    else text = `✕ ${tr('Save failed', 'Ошибка сохранения')}`;
  }

  toastEl.innerHTML = showUndoBtn
    ? `<span>${escapeHtml(text)}</span><button type="button" class="save-toast__undo" id="toastUndoBtn">↩ ${tr('Undo', 'Отменить')}</button>`
    : `<span>${escapeHtml(text)}</span>`;

  if (showUndoBtn) {
    document.getElementById('toastUndoBtn')?.addEventListener('click', () => {
      performUndoLastMove();
    });
  }

  if (status !== 'saving') {
    const timeoutMs = status === 'error' ? 3500 : showUndoBtn ? 4200 : 1600;
    saveToastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible', 'has-undo');
    }, timeoutMs);
  }
}

function isItemContain(item) {
  return String(item?.image_url || '').includes('#contain');
}

function getCleanImageUrl(url) {
  return String(url || '').replace(/#contain$/i, '').trim();
}

function applyImageFitTag(url, fit) {
  const clean = getCleanImageUrl(url);
  if (!clean) return null;
  return fit === 'contain' ? `${clean}#contain` : clean;
}

function getThumbImageUrl(url) {
  const clean = getCleanImageUrl(url);
  if (!clean) return '';
  if (clean.startsWith('data:')) return clean;
  if (clean.includes('media.rawg.io/media/games/')) {
    return clean.replace('media.rawg.io/media/games/', 'media.rawg.io/media/resize/420/-/games/');
  }
  if (clean.includes('media.rawg.io/media/screenshots/')) {
    return clean.replace('media.rawg.io/media/screenshots/', 'media.rawg.io/media/resize/420/-/screenshots/');
  }
  if (clean.includes('image.tmdb.org/t/p/original/')) {
    return clean.replace('image.tmdb.org/t/p/original/', 'image.tmdb.org/t/p/w342/');
  }
  return clean;
}

function formatCssBgVar(url) {
  if (!url) return '';
  const safe = String(url).replace(/["\\]/g, '\\$&');
  return `--bg-url: url("${safe}");`;
}

function getListTiers(list) {
  if (Array.isArray(list?.tiers) && list.tiers.length > 0) {
    return list.tiers;
  }
  return DEFAULT_TIERS.map((x) => ({ ...x }));
}

function getContrastTextColor(hex) {
  const clean = String(hex || '').replace('#', '');
  if (clean.length !== 6) return '#07080b';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.55 ? '#07080b' : '#ffffff';
}

function formatCategory(cat) {
  if (cat === 'Games') return t('catGames');
  if (cat === 'Movies') return t('catMovies');
  if (cat === 'TV Series') return t('catSeries');
  if (cat === 'Other') return t('catOther');
  return cat;
}

function getListItemsCount(list) {
  const arr = list.tier_items || [];
  if (arr.length === 1 && typeof arr[0]?.count === 'number') return arr[0].count;
  return arr.length;
}

function openModal(html) {
  if (typeof activeModalCleanup === 'function') {
    activeModalCleanup();
    activeModalCleanup = null;
  }
  modalContentEl.innerHTML = html;
  modalEl.classList.add('is-open');
  modalEl.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  if (typeof activeModalCleanup === 'function') {
    activeModalCleanup();
    activeModalCleanup = null;
  }
  modalEl.classList.remove('is-open');
  modalEl.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

async function syncCurrentUserProfile() {
  if (!currentUser) {
    currentProfile = null;
    return;
  }
  const { data } = await supabase
    .from('profiles')
    .select('id, username, display_name, bio')
    .eq('id', currentUser.id)
    .single();
  currentProfile = data || null;
}

/* ---------- HEADER ---------- */
function renderHeader() {
  if (headerSubtitleEl) headerSubtitleEl.textContent = t('subtitle');
  const lang = getLang();

  const username = currentProfile?.username || currentUser?.user_metadata?.username;
  const profileLabel = username ? `@${username}` : tr('Profile', 'Профиль');

  const authHtml = currentUser
    ? `${
        username
          ? `<a href="#/u/${encodeURIComponent(username)}" class="btn-hud" style="border-color:rgba(204,255,0,0.5); color:#ccff00;">${escapeHtml(profileLabel)}</a>`
          : `<button type="button" class="btn-hud" id="openMyProfileBtn" style="border-color:rgba(204,255,0,0.5); color:#ccff00;">${escapeHtml(profileLabel)}</button>`
      }
       <button type="button" class="btn-hud" id="signOutBtn">${t('signOutBtn')}</button>`
    : `<button type="button" class="btn-hud" id="openAuthBtn">${t('signInBtn')}</button>`;

  headerControlsEl.innerHTML = `
    <div class="header-actions">
      <button type="button" class="btn-hud" id="openHowToBtn" style="border-color:rgba(204,255,0,0.4); color:#ccff00;">
        ? ${tr('Guide', 'Инструкция')}
      </button>
      <div class="size-switch">
        <button type="button" class="size-switch__btn ${lang === 'en' ? 'is-active' : ''}" data-set-lang="en">EN</button>
        <button type="button" class="size-switch__btn ${lang === 'ru' ? 'is-active' : ''}" data-set-lang="ru">RU</button>
      </div>
      ${authHtml}
    </div>
  `;

  document.getElementById('openHowToBtn')?.addEventListener('click', openHowToUseModal);

  headerControlsEl.querySelectorAll('[data-set-lang]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setLang(btn.dataset.setLang);
      renderHeader();
      renderFooter();
      route();
    });
  });

  document.getElementById('openMyProfileBtn')?.addEventListener('click', () => {
    window.location.hash = '#/me';
  });
  document.getElementById('openAuthBtn')?.addEventListener('click', () => openAuthModal('signin'));
  document.getElementById('signOutBtn')?.addEventListener('click', async () => {
    await signOut();
    currentUser = null;
    currentProfile = null;
    renderHeader();
    route();
  });
}

/* ---------- AUTH MODAL ---------- */
function openAuthModal(mode = 'signin') {
  const isSignUp = mode === 'signup';
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:18px;">${isSignUp ? t('authTitleSignUp') : t('authTitleSignIn')}</h2>
    <form id="authForm" style="display:flex; flex-direction:column; gap:14px;">
      ${
        isSignUp
          ? `<label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
               <span>${t('usernameLabel')}</span>
               <input type="text" name="username" required minlength="3" placeholder="zeroqe" style="${inputStyle}" />
             </label>`
          : ''
      }
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${t('emailLabel')}</span>
        <input type="email" name="email" required placeholder="you@example.com" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${t('passwordLabel')}</span>
        <input type="password" name="password" required minlength="6" placeholder="••••••" style="${inputStyle}" />
      </label>
      <div id="authError" style="color:#ff5c5c; font-size:14px;"></div>
      <button type="submit" class="btn-hud" style="justify-content:center; margin-top:4px;">
        ${isSignUp ? t('submitSignUp') : t('submitSignIn')}
      </button>
      <button type="button" id="switchAuthMode" style="background:none; border:none; color:#ccff00; cursor:pointer; font-size:14px; text-align:left; padding:4px 0;">
        ${isSignUp ? t('switchToSignIn') : t('switchToSignUp')}
      </button>
    </form>
  `);

  document.getElementById('switchAuthMode')?.addEventListener('click', () => {
    openAuthModal(isSignUp ? 'signin' : 'signup');
  });

  document.getElementById('authForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const errEl = document.getElementById('authError');
    try {
      if (isSignUp) {
        await signUpWithEmail(String(fd.get('email')), String(fd.get('password')), String(fd.get('username')));
      } else {
        await signInWithEmail(String(fd.get('email')), String(fd.get('password')));
      }
      currentUser = await getCurrentUser();
      await syncCurrentUserProfile();
      closeModal();
      renderHeader();
      route();
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });
}

/* ---------- CREATE LIST MODAL ---------- */
function openCreateTierlistModal() {
  if (!currentUser) {
    openAuthModal('signin');
    return;
  }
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
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${tr('Access / Visibility', 'Доступ к тир-листу')}</span>
        <select name="visibility" style="${inputStyle}">
          <option value="public">🌐 ${tr('Public (visible to everyone in feed & profile)', 'Открытый (виден всем в общей ленте и профиле)')}</option>
          <option value="unlisted">🔗 ${tr('Link only (hidden from feed, anyone with link can open)', 'Только по ссылке (скрыт из ленты, доступен по прямой ссылке)')}</option>
          <option value="private">🔒 ${tr('Private (visible only to you)', 'Закрытый (виден только тебе)')}</option>
        </select>
      </label>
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
      const created = await createTierlist({
        userId: currentUser.id,
        title: String(fd.get('title')),
        category: String(fd.get('category'))
      });

      const visibility = String(fd.get('visibility') || 'public');
      await supabase
        .from('tierlists')
        .update({ visibility, is_public: visibility === 'public', allow_comments: false })
        .eq('id', created.id);

      closeModal();
      window.location.hash = `#/list/${created.id}`;
    } catch (err) {
      if (errEl) errEl.textContent = err.message;
    }
  });
}

/* ---------- LIST SETTINGS MODAL ---------- */
function openListSettingsModal() {
  const { list } = activeListState;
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
    const updates = activeListState.items.map((it, idx) => ({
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
    const orphanedItems = activeListState.items.filter(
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

/* ---------- EDIT PROFILE MODAL ---------- */
function openEditProfileModal(profile) {
  const inputStyle =
    'padding:12px 14px; font-size:15px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff; width:100%;';

  openModal(`
    <h2 class="modal__title" style="margin-bottom:18px;">${tr('Edit Profile', 'Редактировать профиль')}</h2>
    <form id="editProfileForm" style="display:flex; flex-direction:column; gap:14px;">
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${tr('Display Name', 'Отображаемое имя')}</span>
        <input type="text" name="display_name" required maxlength="40" value="${escapeHtml(profile.display_name || profile.username)}" style="${inputStyle}" />
      </label>
      <label style="display:flex; flex-direction:column; gap:6px; font-size:14px;">
        <span>${tr('Bio / About', 'О себе')}</span>
        <textarea name="bio" rows="3" maxlength="200" placeholder="${tr('Tell something about your taste in games & movies...', 'Пара слов о ваших вкусах в играх и кино...')}" style="${inputStyle}">${escapeHtml(profile.bio || '')}</textarea>
      </label>
      <div id="profileEditError" style="color:#ff5c5c; font-size:14px;"></div>
      <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:4px;">
        <button type="submit" class="btn-hud">${t('saveBtn')}</button>
        <button type="button" class="btn-hud" data-close-modal>${t('cancel')}</button>
      </div>
    </form>
  `);

  document.getElementById('editProfileForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const displayName = String(fd.get('display_name')).trim();
    const bio = String(fd.get('bio') || '').trim();

    const { error } = await supabase
      .from('profiles')
      .update({ display_name: displayName, bio })
      .eq('id', profile.id);

    if (error) {
      document.getElementById('profileEditError').textContent = error.message;
      return;
    }

    await syncCurrentUserProfile();
    renderHeader();
    closeModal();
    renderUserProfileView(profile.username);
  });
}

/* ---------- РЕНДЕР КАРТОЧЕК СПИСКОВ С ПРЕВЬЮ ПОСТЕРОВ ---------- */
function buildTierlistCardsHtml(lists) {
  return lists
    .map((list, idx) => {
      const num = String(idx + 1).padStart(2, '0');
      const username = list.profiles?.username || 'user';
      const author = list.profiles?.display_name || username;
      const count = getListItemsCount(list);
      const likes = (list.tierlist_votes || []).filter((v) => v.vote === 1).length;
      const likesBadge = likes > 0 ? ` • ♥ ${likes}` : '';

      const listTiers = getListTiers(list);
      const weightMap = Object.fromEntries(listTiers.map((r, i) => [r.id, i]));

      const sortedThumbs = [...(list.tier_items || [])]
        .filter((i) => i.image_url)
        .sort((a, b) => (weightMap[a.tier] ?? 99) - (weightMap[b.tier] ?? 99) || (a.position ?? 0) - (b.position ?? 0))
        .slice(0, 4);

      const thumbsHtml = sortedThumbs.length
        ? `<div class="hud-card__thumbs">
             ${[0, 1, 2, 3]
               .map((slot) =>
                 sortedThumbs[slot]
                   ? `<div class="hud-card__thumb"><img src="${escapeHtml(getThumbImageUrl(sortedThumbs[slot].image_url))}" alt="" loading="lazy" /></div>`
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

function bindCardNavigation(container) {
  container.querySelectorAll('[data-open-list]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-author-link]')) return;
      window.location.hash = `#/list/${card.dataset.openList}`;
    });
  });
}

/* ---------- FEED VIEW (#/) ---------- */
async function renderFeedView() {
  const hideOnboarding = localStorage.getItem('tl_hide_onboarding') === '1';

  const onboardingHtml = hideOnboarding
    ? ''
    : `<div class="onboarding-banner" id="onboardingBanner">
         <div class="onboarding-banner__content">
           <div class="onboarding-banner__title">
             <span>👋 ${tr('First time here?', 'Впервые на сайте?')}</span>
             ${tr('Create your tier list or rank a friend’s list in 1 minute', 'Собери свой тир-лист или пройди список друга за 1 минуту')}
           </div>
           <div class="onboarding-banner__text">
             ${tr(
               'Auto-search covers, 1v1 Elo Duels, Pool Roulette, spoiler-free links, and Squad Merge for your whole group.',
               'Автопоиск обложек, дуэли 1 на 1, рулетка из пула, ссылки без спойлеров и сводный тир-лист всей компании.'
             )}
           </div>
         </div>
         <div class="onboarding-banner__actions">
           <button type="button" class="btn-hud" id="bannerOpenGuideBtn" style="border-color:#ccff00; color:#ccff00; min-height:38px; padding:6px 14px !important;">
             📖 ${tr('Open Guide', 'Открыть инструкцию')}
           </button>
           <button type="button" class="onboarding-banner__close" id="bannerCloseBtn" title="${tr('Hide', 'Скрыть')}">✕</button>
         </div>
       </div>`;

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <h1 class="section-head__title">${t('feedTitle')}</h1>
        <span class="section-head__tag">${t('feedTag')}</span>
      </div>
      <div class="section-head__actions" style="display:flex; gap:10px; flex-wrap:wrap;">
        <button type="button" class="btn-hud" id="openSquadMergeFeedBtn" style="border-color:rgba(0,229,255,0.5); color:#67e8f9;">
          👥 ${tr('Squad Merge', 'Сводный тир-лист')}
        </button>
        <button type="button" class="btn-hud" id="createTierlistBtn">${t('createBtn')}</button>
      </div>
    </div>

    ${onboardingHtml}

    <div class="filter-bar" style="margin-bottom:20px;">
      <div class="filter-bar__genres" id="feedCategoryTabs">
        ${CATEGORIES.map((cat) => {
          const label = cat === 'ALL' ? tr('All', 'Все') : formatCategory(cat);
          return `<button type="button" class="genre-chip ${feedState.category === cat ? 'is-active' : ''}" data-feed-cat="${cat}">${escapeHtml(label)}</button>`;
        }).join('')}
      </div>
      <div class="filter-bar__controls">
        <input
          type="search"
          id="feedSearchInput"
          class="feed-search"
          value="${escapeHtml(feedState.search)}"
          placeholder="${tr('Search by title or author...', 'Поиск по названию или автору...')}"
        />
        <select id="feedSortSelect" class="sort-control__select">
          <option value="newest" ${feedState.sort === 'newest' ? 'selected' : ''}>${tr('Newest', 'Новые')}</option>
          <option value="top" ${feedState.sort === 'top' ? 'selected' : ''}>${tr('Most Liked', 'По лайкам')}</option>
          <option value="items" ${feedState.sort === 'items' ? 'selected' : ''}>${tr('Most Items', 'По карточкам')}</option>
        </select>
      </div>
    </div>

    <div id="feedBody" class="state-box">${t('loading')}</div>
  `;

  document.getElementById('bannerOpenGuideBtn')?.addEventListener('click', openHowToUseModal);
  document.getElementById('bannerCloseBtn')?.addEventListener('click', () => {
    localStorage.setItem('tl_hide_onboarding', '1');
    document.getElementById('onboardingBanner')?.remove();
  });

  document.getElementById('openSquadMergeFeedBtn')?.addEventListener('click', () => openMergeTierlistsModal());
  document.getElementById('createTierlistBtn')?.addEventListener('click', openCreateTierlistModal);

  try {
    const rawLists = await fetchPublicTierlists();
    const allLists = rawLists.filter((list) => getListVisibility(list) === 'public');

    const applyFeedFilters = () => {
      const bodyEl = document.getElementById('feedBody');
      if (!bodyEl) return;

      const q = feedState.search.trim().toLowerCase();
      let filtered = allLists.filter((list) => {
        if (feedState.category !== 'ALL' && list.category !== feedState.category) return false;
        if (!q) return true;
        const title = (list.title || '').toLowerCase();
        const author = (list.profiles?.display_name || list.profiles?.username || '').toLowerCase();
        return title.includes(q) || author.includes(q);
      });

      if (feedState.sort === 'top') {
        filtered = [...filtered].sort((a, b) => {
          const la = (a.tierlist_votes || []).filter((v) => v.vote === 1).length;
          const lb = (b.tierlist_votes || []).filter((v) => v.vote === 1).length;
          return lb - la;
        });
      } else if (feedState.sort === 'items') {
        filtered = [...filtered].sort((a, b) => getListItemsCount(b) - getListItemsCount(a));
      }

      if (!filtered.length) {
        bodyEl.className = 'state-box';
        bodyEl.innerHTML = allLists.length
          ? tr('No tier lists match your filters.', 'По вашему запросу ничего не найдено.')
          : t('emptyFeed');
        return;
      }

      bodyEl.className = 'hud-grid';
      bodyEl.innerHTML = buildTierlistCardsHtml(filtered);
      bindCardNavigation(bodyEl);
    };

    document.querySelectorAll('[data-feed-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        feedState.category = btn.dataset.feedCat;
        document.querySelectorAll('[data-feed-cat]').forEach((b) =>
          b.classList.toggle('is-active', b.dataset.feedCat === feedState.category)
        );
        applyFeedFilters();
      });
    });

    document.getElementById('feedSearchInput')?.addEventListener('input', (e) => {
      feedState.search = e.target.value;
      applyFeedFilters();
    });

    document.getElementById('feedSortSelect')?.addEventListener('change', (e) => {
      feedState.sort = e.target.value;
      applyFeedFilters();
    });

    applyFeedFilters();
  } catch (err) {
    const bodyEl = document.getElementById('feedBody');
    if (bodyEl) bodyEl.textContent = err.message;
  }
}

/* ---------- PUBLIC USER PROFILE VIEW (#/u/:username или #/me) — С ВКЛАДКОЙ «ПОНРАВИВШИЕСЯ» ---------- */
async function renderUserProfileView(usernameOrSelf) {
  appEl.innerHTML = `<div class="state-box">${t('loading')}</div>`;

  try {
    let query = supabase
      .from('profiles')
      .select('id, username, display_name, bio, created_at');

    if (usernameOrSelf === '__me__' && currentUser) {
      query = query.eq('id', currentUser.id);
    } else {
      query = query.eq('username', usernameOrSelf);
    }

    const { data: profile, error: profErr } = await query.single();

    if (profErr || !profile) {
      appEl.innerHTML = `
        <div class="section-head">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        </div>
        <div class="state-box">${tr('User not found.', 'Пользователь не найден.')}</div>
      `;
      return;
    }

    const isOwnProfile = Boolean(currentUser && currentUser.id === profile.id);

    let listsQuery = supabase
      .from('tierlists')
      .select(`
        id, title, category, is_public, visibility, tiers, created_at, user_id,
        profiles:user_id ( username, display_name ),
        tier_items ( image_url, tier, position ),
        tierlist_votes ( vote )
      `)
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false });

    if (!isOwnProfile) {
      listsQuery = listsQuery.eq('is_public', true);
    }

    const [ownRes, votesRes] = await Promise.all([
      listsQuery,
      supabase
        .from('tierlist_votes')
        .select('tierlist_id')
        .eq('user_id', profile.id)
        .eq('vote', 1)
    ]);

    if (ownRes.error) throw ownRes.error;

    const lists = isOwnProfile
      ? ownRes.data || []
      : (ownRes.data || []).filter((l) => getListVisibility(l) === 'public');

    let likedLists = [];
    const likedIds = [...new Set((votesRes.data || []).map((v) => v.tierlist_id).filter(Boolean))];
    if (likedIds.length) {
      const { data: rawLiked } = await supabase
        .from('tierlists')
        .select(`
          id, title, category, is_public, visibility, tiers, created_at, user_id,
          profiles:user_id ( username, display_name ),
          tier_items ( image_url, tier, position ),
          tierlist_votes ( vote )
        `)
        .in('id', likedIds);

      const orderMap = new Map(likedIds.map((id, i) => [String(id), i]));
      likedLists = (rawLiked || [])
        .filter((l) => {
          const vis = getListVisibility(l);
          if (vis === 'private' && l.user_id !== currentUser?.id) return false;
          if (!isOwnProfile && vis !== 'public') return false;
          return true;
        })
        .sort((a, b) => (orderMap.get(String(a.id)) ?? 999) - (orderMap.get(String(b.id)) ?? 999));
    }

    const totalItems = lists.reduce((acc, l) => acc + getListItemsCount(l), 0);
    const totalLikes = lists.reduce(
      (acc, l) => acc + (l.tierlist_votes || []).filter((v) => v.vote === 1).length,
      0
    );

    let activeTab = 'OWN'; // OWN | LIKED

    appEl.innerHTML = `
      <div class="section-head">
        <div class="section-head__left">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
          <div>
            <h1 class="section-head__title">${escapeHtml(profile.display_name || profile.username)}</h1>
            <span class="section-head__tag">
              @${escapeHtml(profile.username)} • ${lists.length} ${tr('lists', 'списков')} • ${totalItems} ${t('itemsCount')} • ♥ ${totalLikes}
            </span>
            ${profile.bio ? `<p style="margin:6px 0 0; font-size:14px; color:#a1a1aa; max-width:600px;">${escapeHtml(profile.bio)}</p>` : ''}
          </div>
        </div>
        ${
          isOwnProfile
            ? `<div class="section-head__actions">
                 <button type="button" class="btn-hud" id="editProfileBtn">✎ ${tr('Edit Profile', 'Редактировать профиль')}</button>
                 <button type="button" class="btn-hud" id="createFromProfileBtn">${t('createBtn')}</button>
               </div>`
            : ''
        }
      </div>

      <div class="filter-bar__genres" style="margin-bottom:18px;">
        <button type="button" class="genre-chip is-active" data-profile-tab="OWN">
          📋 ${tr('Tier Lists', 'Тир-листы')} (${lists.length})
        </button>
        <button type="button" class="genre-chip" data-profile-tab="LIKED">
          ♥ ${tr('Liked', 'Понравившиеся')} (${likedLists.length})
        </button>
      </div>

      <div id="profileListsGrid"></div>
    `;

    document.getElementById('editProfileBtn')?.addEventListener('click', () => openEditProfileModal(profile));
    document.getElementById('createFromProfileBtn')?.addEventListener('click', openCreateTierlistModal);

    const renderProfileGrid = () => {
      const gridEl = document.getElementById('profileListsGrid');
      if (!gridEl) return;
      const targetLists = activeTab === 'LIKED' ? likedLists : lists;

      if (!targetLists.length) {
        gridEl.className = 'state-box';
        gridEl.textContent =
          activeTab === 'LIKED'
            ? tr(
                'No liked tier lists yet. Hit ♥ on any list to save it here!',
                'Понравившихся тир-листов пока нет. Нажми ♥ на любом списке, чтобы сохранить его сюда!'
              )
            : tr('This user has not published any tier lists yet.', 'У этого автора пока нет тир-листов.');
        return;
      }

      gridEl.className = 'hud-grid';
      gridEl.innerHTML = buildTierlistCardsHtml(targetLists);
      bindCardNavigation(gridEl);
    };

    appEl.querySelectorAll('[data-profile-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        activeTab = tabBtn.dataset.profileTab;
        appEl.querySelectorAll('[data-profile-tab]').forEach((b) =>
          b.classList.toggle('is-active', b.dataset.profileTab === activeTab)
        );
        renderProfileGrid();
      });
    });

    renderProfileGrid();
  } catch (err) {
    appEl.innerHTML = `<div class="state-box">${escapeHtml(err.message)}</div>`;
  }
}

/* ---------- 🎲 РУЛЕТКА ИЗ ПУЛА (RANDOM PICK & RAPID RANK) ---------- */
function openRouletteModal() {
  const { list } = activeListState;
  const listTiers = getListTiers(list);
  let autoNext = true;

  const getPool = () => activeListState.items.filter((i) => i.tier === 'UNRANKED');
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
        const inTarget = activeListState.items.filter((it) => it.tier === targetTier && it.id !== picked.id);
        picked.position = inTarget.length + 1;

        const updates = activeListState.items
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

  activeModalCleanup = () => clearInterval(spinTimer);
  spinBtn?.addEventListener('click', spinRoulette);
  spinRoulette();
}

/* ---------- ⚔️ ДУЭЛИ 1 НА 1 (ELO PAIRWISE RANKING) ---------- */
function openDuelsModal() {
  const { list } = activeListState;
  const listTiers = getListTiers(list);
  const poolItems = activeListState.items.filter((i) => i.tier === 'UNRANKED');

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

    activeListState.items.forEach((it) => {
      const newTier = assignedTierById.get(String(it.id));
      if (newTier) {
        it.tier = newTier;
      }
    });

    const updates = [];
    [...listTiers.map((r) => r.id), 'UNRANKED'].forEach((zoneId) => {
      const zoneItems = activeListState.items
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

    activeListState.items.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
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
  activeModalCleanup = () => document.removeEventListener('keydown', onDuelKeyDown);

  finishEarlyBtn?.addEventListener('click', () => {
    if (roundsPlayed >= 2) finishAndApplyRanking();
  });

  renderNextMatch();
}

/* ---------- 👥 СВОДНЫЙ ТИР-ЛИСТ КОМПАНИИ (SQUAD MERGE 2–5 СПИСКОВ) ---------- */
function openMergeTierlistsModal(initialListId = null) {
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
        placeholder="${tr('Paste tier list link (https://.../#/list/...)', 'Вставь ссылку на тир-лист друга...')}"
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
          const isOwner = Boolean(currentUser && currentUser.id === fetched.list.user_id);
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
        if (!currentUser) {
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
            userId: currentUser.id,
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
          window.location.hash = `#/list/${newList.id}`;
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
function openBoardStatsModal() {
  const { list, items } = activeListState;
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
function openCompareModal(initialTargetId = null) {
  const { list, items } = activeListState;
  const initialUrl = initialTargetId ? getCleanListUrl(initialTargetId) : '';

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
        <button type="button" id="copyMyListForCompareBtn" style="background:none; border:none; color:#67e8f9; font-size:12px; font-weight:700; cursor:pointer; padding:0;">
          🔗 ${tr('Copy link to this list', 'Скопировать ссылку на мой список')}
        </button>
      </div>

      <div class="compare-input-row">
        <input
          type="text"
          id="compareLinkInput"
          value="${escapeHtml(initialUrl)}"
          placeholder="${tr('https://.../#/list/xxxxxxxx-xxxx-...', 'Вставь ссылку вида https://.../#/list/...')}"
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
      const isTargetOwner = Boolean(currentUser && currentUser.id === targetDetails.list.user_id);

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
          <button type="button" class="btn-hud" id="shareCompareResultBtn" style="min-height:32px; padding:4px 10px !important; font-size:12px !important;">
            🔗 ${tr('Share Result', 'Ссылка на сравнение')}
          </button>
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

  if (initialTargetId) {
    runComparison(initialTargetId);
  } else if (!isTouchDevice()) {
    inputEl?.focus();
  }
}

/* ---------- БЫСТРОЕ МАССОВОЕ НАКИДЫВАНИЕ В ПУЛ (QUICK BATCH ADD) ---------- */
function openQuickBatchModal() {
  const { list, items } = activeListState;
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
          activeListState.items = fresh.items;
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
function openItemEditorModal(existingItem = null) {
  const { list, items } = activeListState;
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
  activeModalCleanup = () => {
    document.removeEventListener('paste', onModalPaste);
  };

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleLocalImageFile(file);
  });

  formEl?.elements.image_url?.addEventListener('input', (e) => {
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

/* ---------- VIEW ITEM DETAILS MODAL (С УЧЁТОМ РЕЖИМА БЕЗ СПОЙЛЕРОВ) ---------- */
function openItemViewModal(item, isOwner) {
  const spoilerFree = Boolean(activeListState?.spoilerFreeMode);
  const listTiers = getListTiers(activeListState?.list);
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

    const allItems = activeListState.items;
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

    activeListState.items = nextItems;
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
    activeModalCleanup = () => document.removeEventListener('keydown', onKeyShortcut);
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

/* ---------- КЛОНИРОВАНИЕ ТИР-ЛИСТА (КОПИЯ ИЛИ ШАБЛОН «ПРОЙТИ САМОМУ») ---------- */
async function cloneCurrentTierlist(asBlankTemplate = false) {
  if (!currentUser) {
    openAuthModal('signin');
    return;
  }
  const { list, items } = activeListState;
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
      userId: currentUser.id,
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

    window.location.hash = `#/list/${newList.id}`;
  } catch (err) {
    alert(err.message);
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = originalText;
    }
  }
}

/* ---------- ЭКСПОРТ ТИР-ЛИСТА В PNG ---------- */
async function exportBoardToPng() {
  const boardEl = document.querySelector('.tier-board');
  const exportBtn = document.getElementById('exportPngBtn');
  if (!boardEl || !exportBtn) return;

  const originalText = exportBtn.textContent;
  exportBtn.disabled = true;
  exportBtn.textContent = tr('Rendering...', 'Рендерим...');

  const imgs = Array.from(boardEl.querySelectorAll('img.tier-item__img'));
  const originalSrcs = imgs.map((img) => img.src);
  const styleBackups = [];

  try {
    await Promise.all(
      imgs.map(
        (img) =>
          new Promise((resolve) => {
            const sourceUrl = img.dataset.orig || img.src;
            if (sourceUrl.startsWith('data:')) {
              resolve();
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

    const canvas = await html2canvas(boardEl, {
      backgroundColor: '#07080b',
      useCORS: true,
      scale: 2
    });

    const link = document.createElement('a');
    const safeSlug = (activeListState.list.title || 'tierlist')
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
      img.src = originalSrcs[idx];
    });
    exportBtn.disabled = false;
    exportBtn.textContent = originalText;
  }
}

/* ---------- SINGLE TIER LIST VIEW (#/list/:id) ---------- */
async function loadAndRenderList(id, { autoCompareTargetId = null, isSpoilerFreeTemplate = false } = {}) {
  appEl.innerHTML = `<div class="state-box">${t('loading')}</div>`;
  lastMoveSnapshot = null;

  try {
    const data = await fetchTierlistDetails(id);
    const visibility = getListVisibility(data.list);
    const isOwner = Boolean(currentUser && currentUser.id === data.list.user_id);

    if (visibility === 'private' && !isOwner) {
      appEl.innerHTML = `
        <div class="section-head">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        </div>
        <div class="state-box">
          🔒 ${tr('This tier list is private and only visible to its author.', 'Этот тир-лист закрыт автором и доступен только ему.')}
        </div>
      `;
      return;
    }

    const isSameList = activeListState?.list?.id === id;
    activeListState = {
      ...data,
      selectedGenre: isSameList ? activeListState.selectedGenre : 'ALL',
      boardSearch: isSameList ? activeListState.boardSearch || '' : '',
      spoilerFreeMode: Boolean(isSpoilerFreeTemplate && data.items.length > 0)
    };
    renderListBoard();

    if (autoCompareTargetId && activeListState.items.length > 0 && !activeListState.spoilerFreeMode) {
      openCompareModal(autoCompareTargetId);
    }
  } catch (err) {
    appEl.innerHTML = `
      <div class="section-head">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
      </div>
      <div class="state-box">${tr('Tier list not found or private.', 'Тир-лист не найден или закрыт автором.')}</div>
    `;
  }
}

function renderCardHtml(item, isOwner) {
  const rawUrl = String(item.image_url || '');
  const cleanUrl = getCleanImageUrl(rawUrl);
  const thumbUrl = getThumbImageUrl(rawUrl);
  const contain = isItemContain(item);
  const safeTitle = escapeHtml(item.title);
  const bgStyle = contain && thumbUrl ? `style='${formatCssBgVar(thumbUrl)}'` : '';
  const allowHtml5Drag = isOwner && !isTouchDevice() && !activeListState?.spoilerFreeMode;

  const media = cleanUrl
    ? `<img
         class="tier-item__img"
         src="${escapeHtml(thumbUrl)}"
         data-orig="${escapeHtml(cleanUrl)}"
         alt="${safeTitle}"
         loading="lazy"
         decoding="async"
         onerror="if(this.dataset.orig && this.src!==this.dataset.orig){this.src=this.dataset.orig;return;}this.outerHTML='<div class=\\'tier-item__fallback\\'>${safeTitle.replace(/'/g, '&#39;')}</div>';"
       />`
    : `<div class="tier-item__fallback">${safeTitle}</div>`;
  return `
    <div class="tier-item ${contain ? 'is-landscape' : ''}" data-item-id="${item.id}" draggable="${allowHtml5Drag ? 'true' : 'false'}" ${bgStyle}>
      ${media}
      <div class="tier-item__hint">${safeTitle}</div>
    </div>
  `;
}

function renderListBoard() {
  const {
    list,
    items,
    votes,
    comments = [],
    selectedGenre,
    boardSearch = '',
    spoilerFreeMode = false
  } = activeListState;
  const isOwner = Boolean(currentUser && currentUser.id === list.user_id);
  const canEditBoard = isOwner && !spoilerFreeMode;
  const username = list.profiles?.username || 'user';
  const author = list.profiles?.display_name || username;
  const listTiers = getListTiers(list);
  const visibility = getListVisibility(list);
  const commentsEnabled = list.allow_comments === true && !spoilerFreeMode;

  const allGenres = [...new Set(items.flatMap((i) => i.genres || []))];
  const qBoard = boardSearch.trim().toLowerCase();

  const filteredItems = items.filter((i) => {
    if (selectedGenre !== 'ALL' && !(i.genres || []).includes(selectedGenre)) return false;
    if (qBoard && !i.title.toLowerCase().includes(qBoard)) return false;
    return true;
  });

  const likesCount = votes.filter((v) => v.vote === 1).length;
  const isLiked = Boolean(currentUser && votes.some((v) => v.user_id === currentUser.id && v.vote === 1));

  const boardSizeClass =
    boardCardSize === 'M' ? 'tier-board--md' : boardCardSize === 'XL' ? 'tier-board--xl' : '';
  const poolSizeClass =
    boardCardSize === 'M' ? 'unranked-pool--md' : boardCardSize === 'XL' ? 'unranked-pool--xl' : '';

  const showFilterBar = allGenres.length > 0 || items.length >= 8;
  const genresBar = showFilterBar
    ? `<div class="filter-bar">
         ${
           allGenres.length
             ? `<div class="filter-bar__genres">
                  <button type="button" class="genre-chip ${selectedGenre === 'ALL' ? 'is-active' : ''}" data-genre="ALL">${t('allGenres')} (${items.length})</button>
                  ${allGenres
                    .map(
                      (g) =>
                        `<button type="button" class="genre-chip ${selectedGenre === g ? 'is-active' : ''}" data-genre="${escapeHtml(g)}">${escapeHtml(g)}</button>`
                    )
                    .join('')}
                </div>`
             : `<div style="font-size:13px; color:#a1a1aa;">${tr('Filter cards on board:', 'Поиск карточки на доске:')}</div>`
         }
         ${
           items.length >= 8
             ? `<div style="min-width:200px; flex:0 1 260px;">
                  <input type="search" id="boardSearchInput" class="feed-search" style="min-width:0;" value="${escapeHtml(boardSearch)}" placeholder="🔍 ${tr('Find on board...', 'Найти на доске...')}" />
                </div>`
             : ''
         }
       </div>`
    : '';

  const rowsHtml = listTiers
    .map((tierObj) => {
      const tierItems = spoilerFreeMode ? [] : filteredItems.filter((i) => i.tier === tierObj.id);
      const cardsHtml = tierItems.length
        ? tierItems.map((item) => renderCardHtml(item, canEditBoard)).join('')
        : `<div class="tier-row__empty">${spoilerFreeMode ? tr('Hidden in spoiler-free mode', 'Скрыто в режиме без спойлеров') : t('emptyTier')}</div>`;

      const textColor = getContrastTextColor(tierObj.color);

      return `
        <div class="tier-row" data-tier="${escapeHtml(tierObj.id)}">
          <div class="tier-row__label" style="background:${escapeHtml(tierObj.color)}; color:${textColor};">
            <span>${escapeHtml(tierObj.label)}</span>
            <span class="tier-row__count">${tierItems.length}</span>
          </div>
          <div class="tier-row__items" data-tier-dropzone="${escapeHtml(tierObj.id)}">${cardsHtml}</div>
        </div>
      `;
    })
    .join('');

  const unrankedItems = spoilerFreeMode
    ? filteredItems
    : filteredItems.filter((i) => i.tier === 'UNRANKED');
  const totalUnranked = items.filter((i) => i.tier === 'UNRANKED').length;
  const showUnrankedPool = canEditBoard || unrankedItems.length > 0;
  const unrankedHtml = showUnrankedPool
    ? `<div class="unranked-pool ${poolSizeClass}">
         <div class="unranked-pool__head">
           <span class="unranked-pool__title">
             ${
               spoilerFreeMode
                 ? `${tr('Spoiler-Free Pool (Ready to Rank)', 'Пул без спойлеров (готово к прохождению)')} (${unrankedItems.length})`
                 : `${tr('Unranked Pool', 'Нераспределённые карточки')} (${unrankedItems.length})`
             }
           </span>
           ${
             canEditBoard
               ? `<div class="unranked-pool__actions">
                    ${
                      totalUnranked >= 2
                        ? `<button type="button" class="btn-hud" id="duelsPoolBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(255,171,0,0.6); color:#ffab00;">
                             ⚔️ ${tr('1v1 Duels', 'Дуэли 1 на 1')}
                           </button>`
                        : ''
                    }
                    ${
                      totalUnranked > 0
                        ? `<button type="button" class="btn-hud" id="roulettePoolBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(0,229,255,0.55); color:#67e8f9;">
                             🎲 ${tr('Roulette', 'Рулетка')}
                           </button>`
                        : ''
                    }
                    <button type="button" class="btn-hud" id="quickBatchBtn" style="min-height:36px; padding:6px 12px !important; border-color:rgba(204,255,0,0.45); color:#ccff00;">
                      ⚡ ${tr('Quick Add to Pool', 'Быстро накидать')}
                    </button>
                  </div>`
               : ''
           }
         </div>
         <div class="unranked-pool__items" data-tier-dropzone="UNRANKED">
           ${
             unrankedItems.length
               ? unrankedItems.map((item) => renderCardHtml(item, canEditBoard)).join('')
               : `<span class="tier-row__empty">${tr('Drop cards here or use Quick Add to collect items before ranking', 'Перетащи сюда карточки или нажми «Быстро накидать», чтобы собрать список перед оценкой')}</span>`
           }
         </div>
       </div>`
    : '';

  const spoilerFreeBannerHtml = spoilerFreeMode
    ? `<div class="onboarding-banner" style="border-color:rgba(0,229,255,0.5); background:linear-gradient(90deg, rgba(0,229,255,0.12) 0%, rgba(18,20,28,0.95) 100%);">
         <div class="onboarding-banner__content">
           <div class="onboarding-banner__title">
             <span style="color:#67e8f9;">🙈 ${tr('Spoiler-Free Template Mode', 'Режим шаблона без спойлеров')}</span>
             ${tr('Author ratings are hidden so you can rank without bias', 'Оценки автора скрыты, чтобы ты мог пройти список сам без подсказок')}
           </div>
           <div class="onboarding-banner__text">
             ${tr(
               'All titles are gathered in the bottom pool below. Clone them into your own list to start ranking!',
               'Все позиции собраны в нижнем пуле. Нажми «Начать проходить», чтобы создать свой пустой тир-лист с этими карточками.'
             )}
           </div>
         </div>
         <div class="onboarding-banner__actions">
           <button type="button" class="btn-hud" id="bannerStartBlindBtn" style="border-color:#ccff00; color:#ccff00; min-height:38px; padding:6px 14px !important;">
             🎮 ${tr('Start Ranking Mine', 'Начать проходить')}
           </button>
           <button type="button" class="btn-hud" id="revealAuthorRatingsBtn" style="min-height:38px; padding:6px 12px !important;">
             👁 ${tr('Show Author Ratings', 'Показать оценки автора')}
           </button>
         </div>
       </div>`
    : '';

  const commentsSectionHtml = commentsEnabled
    ? (() => {
        const commentsHtml = comments.length
          ? comments
              .map((c) => {
                const cUsername = c.profiles?.username || 'user';
                const cAuthor = c.profiles?.display_name || cUsername;
                const canDel = currentUser && (currentUser.id === c.user_id || isOwner);
                return `
                  <div style="padding:14px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; background:rgba(255,255,255,0.03); display:flex; justify-content:space-between; gap:12px;">
                    <div style="min-width:0; overflow-wrap:anywhere;">
                      <a href="#/u/${encodeURIComponent(cUsername)}" style="font-size:13px; font-weight:700; color:#ccff00; text-decoration:none; display:inline-block; margin-bottom:4px;">${escapeHtml(cAuthor)}</a>
                      <div style="font-size:15px; line-height:1.45;">${escapeHtml(c.body)}</div>
                    </div>
                    ${
                      canDel
                        ? `<button type="button" data-del-comment="${c.id}" style="background:none; border:none; color:#ff5c5c; font-size:16px; cursor:pointer; flex-shrink:0;">✕</button>`
                        : ''
                    }
                  </div>
                `;
              })
              .join('')
          : `<p style="opacity:0.65; font-size:15px;">${t('noComments')}</p>`;

        return `
          <section style="margin-top:36px; max-width:760px;">
            <h3 style="margin-bottom:14px; font-family:'Space Grotesk',sans-serif; font-size:18px;">${t('commentsTitle')} (${comments.length})</h3>
            ${
              currentUser
                ? `<form id="commentForm" class="comment-form">
                     <input type="text" name="body" required maxlength="500" placeholder="${t('commentPlaceholder')}" style="flex:1; min-width:0; padding:12px 14px; font-size:14px; border-radius:8px; background:#12141c; border:1px solid rgba(255,255,255,0.2); color:#fff;" />
                     <button type="submit" class="btn-hud">${t('postCommentBtn')}</button>
                   </form>`
                : `<p style="font-size:14px; opacity:0.75; margin-bottom:14px;">${t('signInToComment')}</p>`
            }
            <div style="display:flex; flex-direction:column; gap:10px;">${commentsHtml}</div>
          </section>
        `;
      })()
    : '';

  const visBadge = getVisibilityBadgeHtml(visibility, 'margin-left:6px;');
  const mobileHintText = tr(
    'Tap any card to move it to another row or view review (or hold to drag).',
    'Нажми на карточку, чтобы перенести её в другой ряд или открыть отзыв (либо зажми пальцем для перетаскивания).'
  );

  const isBoardFiltered = selectedGenre !== 'ALL' || Boolean(qBoard);

  appEl.innerHTML = `
    <div class="section-head">
      <div class="section-head__left">
        <a href="#/" class="btn-hud">${t('backToFeed')}</a>
        <div style="min-width:0;">
          <h1 class="section-head__title" style="display:flex; align-items:center; flex-wrap:wrap; gap:6px;">
            ${escapeHtml(list.title)}${visBadge}
          </h1>
          <span class="section-head__tag">
            // ${escapeHtml(formatCategory(list.category))} • ${t('byAuthor')}
            <a href="#/u/${encodeURIComponent(username)}" style="color:inherit; text-decoration:underline;">${escapeHtml(author)}</a>
          </span>
        </div>
      </div>
      <div class="section-head__actions" style="display:flex; gap:10px; flex-wrap:wrap; align-items:center;">
        <div class="size-switch">
          ${['M', 'L', 'XL']
            .map(
              (sz) =>
                `<button type="button" class="size-switch__btn ${boardCardSize === sz ? 'is-active' : ''}" data-card-size="${sz}">${sz}</button>`
            )
            .join('')}
        </div>
        <button type="button" class="btn-hud like-btn ${isLiked ? 'is-liked' : ''}" id="likeBtn">♥ ${likesCount}</button>
        ${
          items.length && !spoilerFreeMode
            ? `<button type="button" class="btn-hud" id="compareListsBtn">🆚 ${tr('Compare', 'Сравнить')}</button>
               <button type="button" class="btn-hud" id="mergeWithThisBtn">👥 ${tr('Squad Merge', 'Сводный')}</button>
               <button type="button" class="btn-hud" id="boardStatsBtn">📊 ${tr('Stats', 'Статистика')}</button>`
            : ''
        }
        <button type="button" class="btn-hud" id="shareLinkBtn">🔗 ${tr('Share', 'Ссылка')}</button>
        ${
          items.length
            ? `<button type="button" class="btn-hud" id="shareNoSpoilerBtn" style="border-color:rgba(0,229,255,0.45); color:#67e8f9;">🙈 ${tr('Blind Link', 'Без спойлеров')}</button>`
            : ''
        }
        ${!spoilerFreeMode ? `<button type="button" class="btn-hud" id="exportPngBtn">⬇ PNG</button>` : ''}
        ${
          items.length
            ? `<button type="button" class="btn-hud" id="templateListBtn" style="border-color:rgba(204,255,0,0.6); color:#ccff00;">🎮 ${tr('Rank Yourself', 'Пройти самому')}</button>`
            : ''
        }
        ${
          !spoilerFreeMode
            ? `<button type="button" class="btn-hud" id="cloneListBtn">⧉ ${tr('Copy List', 'Копировать себе')}</button>`
            : ''
        }
        ${
          canEditBoard
            ? `<button type="button" class="btn-hud" id="listSettingsBtn">⚙ ${tr('Settings', 'Настройки')}</button>
               <button type="button" class="btn-hud" id="addItemBtn">${t('addItemBtn')}</button>
               <button type="button" class="btn-hud" id="deleteListBtn" style="border-color:#ff5c5c; color:#ff5c5c;">${t('deleteListBtn')}</button>`
            : ''
        }
      </div>
    </div>

    ${spoilerFreeBannerHtml}
    ${canEditBoard ? `<p class="drag-hint">${isTouchDevice() ? mobileHintText : t('dragHint')}</p>` : ''}
    ${genresBar}
    <div class="tier-board ${boardSizeClass}">${rowsHtml}</div>
    ${unrankedHtml}
    ${commentsSectionHtml}
  `;

  document.getElementById('bannerStartBlindBtn')?.addEventListener('click', () => cloneCurrentTierlist(true));
  document.getElementById('revealAuthorRatingsBtn')?.addEventListener('click', () => {
    activeListState.spoilerFreeMode = false;
    renderListBoard();
  });

  appEl.querySelectorAll('[data-card-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      boardCardSize = btn.dataset.cardSize;
      localStorage.setItem('tl_card_size', boardCardSize);
      renderListBoard();
    });
  });

  appEl.querySelectorAll('[data-genre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeListState.selectedGenre = btn.dataset.genre;
      renderListBoard();
    });
  });

  const boardSearchInp = document.getElementById('boardSearchInput');
  boardSearchInp?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart || 0;
    activeListState.boardSearch = e.target.value;
    renderListBoard();
    const nextInp = document.getElementById('boardSearchInput');
    if (nextInp) {
      nextInp.focus();
      nextInp.setSelectionRange(pos, pos);
    }
  });

  let blockClickAfterTouchDrag = false;
  appEl.querySelectorAll('.tier-item').forEach((card) => {
    card.addEventListener('click', () => {
      if (blockClickAfterTouchDrag) {
        blockClickAfterTouchDrag = false;
        return;
      }
      const item = activeListState.items.find((i) => String(i.id) === String(card.dataset.itemId));
      if (item) openItemViewModal(item, canEditBoard);
    });
  });

  document.getElementById('compareListsBtn')?.addEventListener('click', () => openCompareModal());
  document.getElementById('mergeWithThisBtn')?.addEventListener('click', () => openMergeTierlistsModal(list.id));
  document.getElementById('boardStatsBtn')?.addEventListener('click', openBoardStatsModal);
  document.getElementById('shareLinkBtn')?.addEventListener('click', () =>
    copyShareUrl(getCleanListUrl(list.id))
  );
  document.getElementById('shareNoSpoilerBtn')?.addEventListener('click', () =>
    copyShareUrl(
      getNoSpoilerTemplateUrl(list.id),
      `🙈 ${tr('Spoiler-free template link copied!', 'Ссылка без спойлеров скопирована!')}`
    )
  );
  document.getElementById('exportPngBtn')?.addEventListener('click', exportBoardToPng);
  document.getElementById('templateListBtn')?.addEventListener('click', () => cloneCurrentTierlist(true));
  document.getElementById('cloneListBtn')?.addEventListener('click', () => cloneCurrentTierlist(false));
  document.getElementById('listSettingsBtn')?.addEventListener('click', openListSettingsModal);
  document.getElementById('duelsPoolBtn')?.addEventListener('click', openDuelsModal);
  document.getElementById('roulettePoolBtn')?.addEventListener('click', openRouletteModal);
  document.getElementById('quickBatchBtn')?.addEventListener('click', openQuickBatchModal);
  document.getElementById('addItemBtn')?.addEventListener('click', () => openItemEditorModal(null));
  document.getElementById('deleteListBtn')?.addEventListener('click', async () => {
    if (!confirm(t('confirmDeleteList'))) return;
    await deleteTierlist(list.id);
    window.location.hash = '#/';
  });

  if (canEditBoard && !isBoardFiltered) {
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
        if (countEl) countEl.textContent = String(count);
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
          titleEl.textContent = `${tr('Unranked Pool', 'Нераспределённые карточки')} (${count})`;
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

      const itemMap = new Map(activeListState.items.map((it) => [String(it.id), it]));
      const newOrderedItems = [];
      const updates = [];

      appEl.querySelectorAll('[data-tier-dropzone]').forEach((zone) => {
        const zoneKey = zone.dataset.tierDropzone;
        const zoneCards = Array.from(zone.querySelectorAll('.tier-item'));
        zoneCards.forEach((el, idx) => {
          const it = itemMap.get(String(el.dataset.itemId));
          if (it) {
            it.tier = zoneKey;
            it.position = idx + 1;
            newOrderedItems.push(it);
            updates.push({ id: it.id, tier: zoneKey, position: it.position });
          }
        });
      });

      activeListState.items.forEach((it) => {
        if (!newOrderedItems.includes(it)) newOrderedItems.push(it);
      });
      activeListState.items = newOrderedItems;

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

    const moveCardUnderPointer = (clientX, clientY) => {
      if (!draggedEl) return;
      const under = document.elementFromPoint(clientX, clientY);
      const container = under?.closest('.tier-row, .unranked-pool');
      if (!container) return;
      const zone = container.querySelector('[data-tier-dropzone]');
      if (!zone) return;

      appEl.querySelectorAll('.is-drag-over').forEach((el) => {
        if (el !== container) el.classList.remove('is-drag-over');
      });
      container.classList.add('is-drag-over');

      zone.querySelector('.tier-row__empty')?.remove();
      const afterEl = getDragAfterElement(zone, clientX, clientY);
      if (afterEl == null) {
        if (zone.lastElementChild !== draggedEl) {
          zone.appendChild(draggedEl);
        }
      } else if (afterEl !== draggedEl && draggedEl.nextElementSibling !== afterEl) {
        zone.insertBefore(draggedEl, afterEl);
      }
    };

    appEl.querySelectorAll('.tier-item').forEach((card) => {
      card.addEventListener('dragstart', (e) => {
        captureMoveSnapshot();
        draggedItemId = card.dataset.itemId;
        draggedEl = card;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', draggedItemId);
        }
        requestAnimationFrame(() => {
          card.classList.add('is-dragging');
        });
      });

      card.addEventListener('dragend', async () => {
        card.classList.remove('is-dragging');
        appEl.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        draggedEl = null;
        draggedItemId = null;
        await commitBoardOrder();
      });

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
            captureMoveSnapshot();
            isTouchDragging = true;
            blockClickAfterTouchDrag = true;
            draggedEl = card;
            draggedItemId = card.dataset.itemId;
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
          moveCardUnderPointer(touch.clientX, touch.clientY);
        },
        { passive: false }
      );

      const endTouchDrag = async () => {
        clearTimeout(holdTimer);
        if (!isTouchDragging) return;
        isTouchDragging = false;
        card.classList.remove('is-dragging');
        appEl.querySelectorAll('.is-drag-over').forEach((el) => el.classList.remove('is-drag-over'));
        draggedEl = null;
        draggedItemId = null;
        await commitBoardOrder();
      };

      card.addEventListener('touchend', endTouchDrag);
      card.addEventListener('touchcancel', endTouchDrag);
    });

    appEl.querySelectorAll('.tier-row, .unranked-pool').forEach((container) => {
      const zone = container.querySelector('[data-tier-dropzone]');
      if (!zone) return;

      container.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (!draggedEl) return;

        appEl.querySelectorAll('.is-drag-over').forEach((el) => {
          if (el !== container) el.classList.remove('is-drag-over');
        });
        container.classList.add('is-drag-over');

        zone.querySelector('.tier-row__empty')?.remove();
        const afterEl = getDragAfterElement(zone, e.clientX, e.clientY);
        if (afterEl == null) {
          if (zone.lastElementChild !== draggedEl) {
            zone.appendChild(draggedEl);
          }
        } else if (afterEl !== draggedEl && draggedEl.nextElementSibling !== afterEl) {
          zone.insertBefore(draggedEl, afterEl);
        }
      });

      container.addEventListener('drop', (e) => {
        e.preventDefault();
      });
    });
  }

  document.getElementById('likeBtn')?.addEventListener('click', async () => {
    if (!currentUser) {
      openAuthModal('signin');
      return;
    }
    await toggleVote({
      userId: currentUser.id,
      tierlistId: list.id,
      currentVote: isLiked ? 1 : 0,
      targetVote: 1
    });
    await loadAndRenderList(list.id, { isSpoilerFreeTemplate: spoilerFreeMode });
  });

  document.getElementById('commentForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get('body') || '').trim();
    if (!body) return;
    await addComment({ userId: currentUser.id, tierlistId: list.id, body });
    await loadAndRenderList(list.id);
  });

  appEl.querySelectorAll('[data-del-comment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await deleteComment(btn.dataset.delComment);
      await loadAndRenderList(list.id);
    });
  });
}

/* ---------- ROUTER ---------- */
function route() {
  const hash = window.location.hash || '#/';
  const listMatch = hash.match(/^#\/list\/([0-9a-f-]+)(?:\?(.*))?$/i);
  const userMatch = hash.match(/^#\/u\/([^/?#]+)$/i);

  if (hash === '#/privacy' || hash === '#/terms' || hash === '#/dmca') {
    activeListState = null;
    renderLegalView(hash.slice(2));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } else if (listMatch) {
    const queryParams = new URLSearchParams(listMatch[2] || '');
    const compareTargetId = extractTierlistId(
      queryParams.get('compare') || queryParams.get('vs') || ''
    );
    const isSpoilerFreeTemplate = queryParams.get('template') === '1';
    loadAndRenderList(listMatch[1], { autoCompareTargetId: compareTargetId, isSpoilerFreeTemplate });
  } else if (hash === '#/me') {
    activeListState = null;
    renderUserProfileView('__me__');
  } else if (userMatch) {
    activeListState = null;
    renderUserProfileView(decodeURIComponent(userMatch[1]));
  } else {
    activeListState = null;
    renderFeedView();
  }
}

modalEl.addEventListener('click', (e) => {
  if (e.target.hasAttribute('data-close-modal')) closeModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalEl.classList.contains('is-open')) closeModal();
});
window.addEventListener('hashchange', route);

async function init() {
  setLang(getLang());
  currentUser = await getCurrentUser();
  await syncCurrentUserProfile();
  renderHeader();
  renderFooter();
  route();

  supabase.auth.onAuthStateChange(async (_event, session) => {
    currentUser = session?.user || null;
    await syncCurrentUserProfile();
    renderHeader();
  });
}

init();