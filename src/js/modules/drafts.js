import * as api from '../supabase.js';
import { state, DEFAULT_TIERS } from './store.js';
import { tr } from './shared.js';

const prefix = 'tl_draft:';
export const isDraft = id => /^draft-(new-)?[a-f0-9-]+$/i.test(id);
export const draftNotice = () => tr('Draft saved locally in this browser', 'Черновик сохранён локально в браузере');

export function hasDraft(id) {
  return isDraft(id) && Boolean(localStorage.getItem(prefix + id));
}

function read(id) {
  const data = JSON.parse(localStorage.getItem(prefix + id));
  if (data?.list?.id !== id || !Array.isArray(data.items)) throw new Error(tr('Draft unavailable', 'Черновик недоступен'));
  return data;
}

function persist({ list, items }) {
  const notice = document.getElementById('draftNotice');
  try {
    localStorage.setItem(prefix + list.id, JSON.stringify({ list, items }));
    if (notice) notice.textContent = draftNotice();
  } catch {
    const message = tr('Cannot save locally. Check browser storage or use smaller images.',
      'Не удалось сохранить черновик. Проверь место в браузере или уменьши картинки.');
    if (notice) notice.textContent = message;
    throw new Error(message);
  }
}

export function prepareDraft({ id: source, title, category, tiers }, cards = []) {
  const id = 'draft-' + (source || 'new-' + crypto.randomUUID());
  const compareSource = source && cards.some(item => item.tier !== 'UNRANKED') ? source : undefined;
  if (!hasDraft(id)) {
    const list = { id, title, category, compareSource, tiers: tiers?.length ? tiers : DEFAULT_TIERS };
    const items = cards.map(({ title, image_url, genres }, i) => ({
      id: crypto.randomUUID(), tierlist_id: id, title, image_url, genres: genres || [],
      tier: 'UNRANKED', position: i + 1
    }));
    persist({ list, items });
  } else if (source) {
    const draft = read(id);
    if (draft.list.compareSource !== compareSource) {
      draft.list.compareSource = compareSource;
      persist(draft);
    }
  }
  return id;
}

export function startDraft(list, cards) {
  window.location.hash = '#/draft/' + prepareDraft(list, cards);
}

export function draftLinks() {
  const lists = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    const id = key.slice(prefix.length);
    if (!isDraft(id)) continue;
    try { lists.push(read(id).list); } catch { /* Skip damaged entries. */ }
  }
  return lists;
}

export async function fetchTierlistDetails(id) {
  if (!isDraft(id)) return api.fetchTierlistDetails(id);
  const draft = read(id);
  draft.items.sort((a, b) => a.position - b.position);
  return { ...draft, votes: [], comments: [] };
}

export async function saveItemsOrder(updates) {
  const board = state.activeListState;
  if (!isDraft(board?.list?.id)) return api.saveItemsOrder(updates);
  persist(board);
}

export async function upsertTierItem(item) {
  if (!isDraft(item.tierlist_id)) return api.upsertTierItem(item);
  const draft = read(item.tierlist_id);
  if (item.id) draft.items = draft.items.map(old => old.id === item.id ? item : old);
  else draft.items.push({ ...item, id: crypto.randomUUID() });
  persist(draft);
}

export async function deleteTierItem(id) {
  const listId = state.activeListState?.list.id;
  if (!isDraft(listId)) return api.deleteTierItem(id);
  const draft = read(listId);
  draft.items = draft.items.filter(item => item.id !== id);
  persist(draft);
}

let saving;
export function transferDraft(id, visibility = 'private') {
  if (!saving) saving = upload(id, visibility).finally(() => { saving = null; });
  return saving;
}

async function upload(id, visibility) {
  const snapshot = localStorage.getItem(prefix + id);
  const { list, items } = read(id);
  const user_id = state.currentUser.id;
  // Stage privately until every card has been inserted.
  const { data, error } = await api.supabase.from('tierlists').insert({
    user_id, title: list.title, category: list.category, tiers: list.tiers,
    visibility: 'private', is_public: false, allow_comments: false
  }).select('id').single();
  if (error) throw error;
  try {
    if (items.length) {
      const rows = items.map(({ tier, title, image_url, genres, position, reason, pros, cons }) => ({
        tierlist_id: data.id, tier, title, image_url, genres, position,
        reason: reason ?? null, pros: pros ?? null, cons: cons ?? null
      }));
      const result = await api.supabase.from('tier_items').insert(rows);
      if (result.error) throw result.error;
    }
    if (visibility !== 'private') {
      const result = await api.supabase.from('tierlists')
        .update({ visibility, is_public: visibility === 'public' }).eq('id', data.id).select('id').single();
      if (result.error) throw result.error;
    }
  } catch (error) {
    await api.deleteTierlist(data.id).catch(console.error);
    throw error;
  }
  // A second tab may have continued editing while the upload was running.
  if (localStorage.getItem(prefix + id) === snapshot) localStorage.removeItem(prefix + id);
  return data.id;
}
