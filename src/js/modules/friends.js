import {
  supabase, fetchFriendships, getFriendshipStatus, searchProfiles, sendFriendRequest,
  acceptFriendRequest, declineFriendRequest, cancelFriendRequest, removeFriend
} from '../supabase.js';
import { state } from './store.js';
import { tr, escapeHtml, getListTiers } from './shared.js';

const actions = { send: sendFriendRequest, accept: acceptFriendRequest,
  decline: declineFriendRequest, cancel: cancelFriendRequest, remove: removeFriend };

function controls(userId, relation) {
  const button = (action, label) =>
    `<button type="button" class="genre-chip" data-action="${action}" data-id="${relation?.id || userId}">${label}</button>`;
  if (!relation) return button('send', tr('+ Add friend', '+ Добавить в друзья'));
  if (relation.status === 'accepted') return button('remove', tr('✓ Friends (Remove)', '✓ В друзьях (Удалить)'));
  if (relation.requester_id === state.currentUser.id) {
    return button('cancel', tr('Request sent (Cancel)', 'Заявка отправлена (Отменить)'));
  }
  return button('accept', tr('Accept request', 'Принять заявку')) + button('decline', tr('Decline', 'Отклонить'));
}

function manage(root, refresh) {
  root.onclick = async event => {
    const button = event.target.closest('[data-action]');
    if (!button || root.dataset.busy) return;
    const { action, id } = button.dataset;
    if (action === 'remove' && !confirm(tr('Remove this friend?', 'Удалить из друзей?'))) return;
    root.dataset.busy = '1';
    button.disabled = true;
    try {
      await actions[action](id);
      if (root.isConnected) await refresh();
    } catch (error) {
      alert(tr('Could not update friends. ', 'Не удалось обновить друзей. ') + error.message);
    } finally {
      button.disabled = false;
      delete root.dataset.busy;
    }
  };
}

export function tasteMatch(lists, me) {
  const maps = [new Map(), new Map()];
  for (const list of lists) {
    const map = maps[Number(list.user_id !== me)];
    const tiers = getListTiers(list);
    for (const item of list.tier_items) {
      const key = item.title?.trim().toLowerCase();
      const rank = tiers.findIndex(tier => tier.id === item.tier);
      if (!key || item.tier === 'UNRANKED' || rank < 0) continue;
      const entry = map.get(key) || { sum: 0, count: 0 };
      entry.sum += 100 - 100 * rank / Math.max(1, tiers.length - 1);
      entry.count++;
      map.set(key, entry);
    }
  }
  let diff = 0, count = 0;
  for (const [key, a] of maps[0]) {
    const b = maps[1].get(key);
    if (!b) continue;
    diff += Math.abs(a.sum / a.count - b.sum / b.count);
    count++;
  }
  return count ? Math.round(100 - diff / count) : null;
}

export async function showRelationship(root, badge, profile, refresh) {
  try {
    const relation = await getFriendshipStatus(profile.id);
    if (!root.isConnected) return;
    root.innerHTML = controls(profile.id, relation);
    manage(root, refresh);
    if (relation?.status !== 'accepted') return;
    const me = state.currentUser.id;
    const { data, error } = await supabase.from('tierlists')
      .select('user_id, tiers, tier_items(title,tier)')
      .in('user_id', [me, profile.id]).in('visibility', ['public', 'friends']);
    if (error) throw error;
    const match = tasteMatch(data, me);
    badge.textContent = match === null ? tr('No shared ratings yet', 'Нет общих оценок')
      : tr('Taste match ', 'Совпадение вкусов ') + match + '%';
  } catch {
    (root.childElementCount ? badge : root).textContent = tr('Unavailable', 'Недоступно');
  }
}

export async function showFriends(root, tab) {
  let groups;
  const label = tr('Friends', 'Друзья');
  const search = tr('Search by @username', 'Поиск по @нику');
  root.innerHTML = `<input type="search" class="feed-search" aria-label="${search}" placeholder="${search}">
    <div data-results aria-live="polite"></div><div data-groups></div>`;
  const input = root.querySelector('input');
  const results = root.querySelector('[data-results]');
  const container = root.querySelector('[data-groups]');
  const row = ({ profile, ...relation }) => !profile ? '' : `
    <div class="friend-row">
      <a href="#/u/${encodeURIComponent(profile.username)}">@${escapeHtml(profile.username)}</a>
      <div class="friend-actions">${controls(profile.id, relation.id ? relation : null)}</div>
    </div>`;
  let version = 0;
  async function find() {
    const query = input.value.trim().replace(/^@/, '');
    const current = ++version;
    results.replaceChildren();
    if (!query || !groups) return;
    try {
      const users = await searchProfiles(query);
      if (current !== version) return;
      const relations = Object.values(groups).flat();
      results.innerHTML = users.map(profile => row(relations.find(r => r.profile?.id === profile.id) || { profile })).join('')
        || tr('No users found', 'Пользователи не найдены');
    } catch { if (current === version) results.textContent = tr('Search failed', 'Ошибка поиска'); }
  }
  let timer;
  input.oninput = () => {
    version++;
    clearTimeout(timer);
    timer = setTimeout(find, 250);
  };
  async function refresh() {
    const data = await fetchFriendships();
    if (!root.isConnected) return;
    groups = data;
    tab.textContent = '👥 ' + label + ' (' + groups.friends.length + ')';
    const sections = { incoming: tr('Incoming requests', 'Входящие заявки'),
      outgoing: tr('Sent requests', 'Исходящие заявки'), friends: label };
    container.innerHTML = Object.entries(sections).map(([key, title]) =>
      `<section><h3>${title} (${groups[key].length})</h3>${groups[key].map(row).join('') || '—'}</section>`).join('');
    await find();
  }
  manage(root, refresh);
  try { await refresh(); }
  catch { container.textContent = tr('Could not load friends', 'Не удалось загрузить друзей'); }
}

export async function mountFriendPicker(input, select) {
  if (!state.currentUser) return;
  const block = document.createElement('div');
  block.className = 'friend-picker';
  input.closest('.compare-input-row').after(block);
  try {
    const { friends } = await fetchFriendships();
    if (!friends.length || !block.isConnected) return;
    block.innerHTML = `<h4>👥 ${tr('Choose a friend', 'Выбрать друга')}</h4>
      <div class="friend-actions">${friends.map(({ profile }) => profile ?
        `<button class="genre-chip" data-friend="${profile.id}">@${escapeHtml(profile.username)}</button>` : '').join('')}</div>
      <div class="friend-actions" aria-live="polite"></div>`;
    const lists = block.lastElementChild;
    let selected;
    block.onclick = async event => {
      const button = event.target.closest('button');
      if (!button) return;
      if (button.dataset.list) return select(button.dataset.list);
      selected?.classList.remove('is-active');
      selected = button;
      selected.classList.add('is-active');
      lists.textContent = tr('Loading…', 'Загрузка…');
      const { data, error } = await supabase.from('tierlists').select('id,title,visibility')
        .eq('user_id', button.dataset.friend).in('visibility', ['public','friends'])
        .order('created_at', { ascending: false });
      if (button !== selected) return;
      if (error) { lists.textContent = tr('Could not load lists', 'Ошибка загрузки списков'); return; }
      lists.innerHTML = data.filter(list => list.id !== state.activeListState?.list.id).map(list =>
        `<button class="genre-chip" data-list="${list.id}">${list.visibility === 'friends' ? '👥 ' : ''}${escapeHtml(list.title)}</button>`
      ).join('') || tr('No available lists', 'Нет доступных списков');
    };
  } catch { block.textContent = tr('Friends unavailable', 'Друзья недоступны'); }
}
