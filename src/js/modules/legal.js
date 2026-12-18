import { siteTitle } from './list-url.js';
import { t } from '../i18n.js';
import { appEl } from './store.js';
import { escapeHtml, supportLink, tr } from './shared.js';

const LEGAL_CONTACT_EMAIL = 'tierlist.app.legal@gmail.com';
function getSiteBrandName() {
  const host = window.location.hostname;
  if (host && host !== 'localhost' && host !== '127.0.0.1') {
    return host.replace(/^www\./i, '');
  }
  const titlePart = siteTitle.split('|')[0].trim();
  return titlePart || 'tierlist.app';
}

/* ---------- ФУТЕР С КОПИРАЙТОМ И ПРАВИЛАМИ ---------- */
export function renderFooter() {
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
      ${supportLink()}
    </div>
  `;
}

/* ---------- ЮРИДИЧЕСКИЕ СТРАНИЦЫ (#/privacy, #/terms, #/dmca) ---------- */
export function renderLegalView(docType) {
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
