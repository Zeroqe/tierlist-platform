import { showFriends, showRelationship } from './friends.js';
import { supabase } from '../supabase.js';
import { t } from '../i18n.js';
import { appEl, state } from './store.js';
import { escapeHtml, supportLink, tr, getListVisibility, getListItemsCount } from './shared.js';
import { openModal, closeModal } from './modal.js';
import { syncCurrentUserProfile, renderHeader } from './auth.js';
import { openCreateTierlistModal } from './list-settings.js';
import { buildTierlistCardsHtml, bindCardNavigation, cardSkeletons } from './cards.js';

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

/* ---------- PUBLIC USER PROFILE VIEW (#/u/:username или #/me) — С ВКЛАДКОЙ «ПОНРАВИВШИЕСЯ» ---------- */
export async function renderUserProfileView(usernameOrSelf) {
  appEl.innerHTML = cardSkeletons();

  try {
    let query = supabase
      .from('profiles')
      .select('id, username, display_name, bio, created_at');

    if (usernameOrSelf === '__me__' && state.currentUser) {
      query = query.eq('id', state.currentUser.id);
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

    const isOwnProfile = Boolean(state.currentUser && state.currentUser.id === profile.id);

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
      listsQuery = listsQuery.or('visibility.eq.friends,is_public.eq.true');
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
      : (ownRes.data || []).filter((l) => ['friends','public'].includes(getListVisibility(l)));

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
          if (vis === 'private' && l.user_id !== state.currentUser?.id) return false;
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

    let activeTab = 'OWN';

    appEl.innerHTML = `
      <div class="section-head">
        <div class="section-head__left">
          <a href="#/" class="btn-hud">${t('backToFeed')}</a>
          <div>
            <h1 class="section-head__title">${escapeHtml(profile.display_name || profile.username)}</h1>
            <span class="section-head__tag">
              @${escapeHtml(profile.username)} <span class="taste-match" id="tasteMatch"></span> • ${lists.length} ${tr('lists', 'списков')} • ${totalItems} ${t('itemsCount')} • ♥ ${totalLikes}
            </span>
            ${profile.bio ? `<p style="margin:6px 0 0; font-size:14px; color:#a1a1aa; max-width:600px;">${escapeHtml(profile.bio)}</p>` : ''}
          </div>
        </div>
        ${
          isOwnProfile
            ? `<div class="section-head__actions">
                 <button type="button" class="btn-hud" id="editProfileBtn">✎ ${tr('Edit Profile', 'Редактировать профиль')}</button>
                 <button type="button" class="btn-hud" id="createFromProfileBtn">${t('createBtn')}</button>
                 ${supportLink()}
               </div>`
            : state.currentUser ? '<div class="friend-actions" id="relationship"></div>' : ''
        }
      </div>

      <div class="filter-bar__genres" style="margin-bottom:18px;">
        <button type="button" class="genre-chip is-active" data-profile-tab="OWN">
          📋 ${tr('Tier Lists', 'Тир-листы')} (${lists.length})
        </button>
        <button type="button" class="genre-chip" data-profile-tab="LIKED">
          ♥ ${tr('Liked', 'Понравившиеся')} (${likedLists.length})
        </button>
        ${isOwnProfile ? `<button class="genre-chip" data-profile-tab="FRIENDS">👥 ${tr('Friends', 'Друзья')} (…)</button>` : ''}
      </div>
      <div id="friendPanel" class="friend-panel" hidden></div>
      <div id="profileListsGrid"></div>
    `;

    const panel = document.getElementById('friendPanel');
    const relationship = document.getElementById('relationship');
    if (relationship) showRelationship(relationship, document.getElementById('tasteMatch'), profile,
      () => renderUserProfileView(usernameOrSelf));
    if (isOwnProfile) showFriends(panel, appEl.querySelector('[data-profile-tab="FRIENDS"]'));

    document.getElementById('editProfileBtn')?.addEventListener('click', () => openEditProfileModal(profile));
    document.getElementById('createFromProfileBtn')?.addEventListener('click', openCreateTierlistModal);

    const renderProfileGrid = () => {
      const gridEl = document.getElementById('profileListsGrid');
      if (!gridEl) return;
      panel.hidden = activeTab !== 'FRIENDS';
      gridEl.hidden = !panel.hidden;
      if (!panel.hidden) {
        gridEl.className = '';
        gridEl.replaceChildren();
        return;
      }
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
