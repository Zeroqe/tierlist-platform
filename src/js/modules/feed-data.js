import { fetchFriendsTierlists, fetchPublicTierlists, fetchPreviewImages } from '../supabase.js';
import { DEFAULT_TIERS } from './store.js';

export const PAGE_SIZE = 12;
const rank = new Map(DEFAULT_TIERS.map(({ id }, index) => [id, index]));

function pickCovers(candidates) {
  return candidates.sort((a, b) =>
    (rank.get(a.tier) ?? 99) - (rank.get(b.tier) ?? 99) ||
    (a.position ?? 0) - (b.position ?? 0)
  ).slice(0, 4);
}

// Global substring search and sorting by related counts need a lightweight
// index. The default chronological feed skips this scan entirely.
async function loadIndex(category, signal, fetchRows) {
  const rows = [];
  // Friend pages pass UUIDs to the same tierlists query as Community.
  const limit = fetchRows === fetchFriendsTierlists ? 100 : 250;
  while (true) {
    const batch = await fetchRows({
      category, offset: rows.length, limit, indexOnly: true, signal
    });
    rows.push(...batch);
    if (batch.length < limit) return rows;
  }
}

export function filterIndex(rows, search, sort) {
  const q = search.trim().toLowerCase();
  const matches = rows.filter(({ title, profiles }) =>
    !q || title?.toLowerCase().includes(q) ||
    (profiles?.display_name || profiles?.username || '').toLowerCase().includes(q)
  );
  if (sort !== 'newest') {
    const field = sort === 'top' ? 'likes' : 'tier_items';
    matches.sort((a, b) => (b[field][0]?.count ?? 0) - (a[field][0]?.count ?? 0));
  }
  return matches;
}

export function createFeedLoader(friendsOnly = false) {
  const fetchRows = friendsOnly ? fetchFriendsTierlists : fetchPublicTierlists;
  const indexes = new Map();
  return async ({ category, search, sort }, offset, signal) => {
    let rows, hasMore;
    if (search.trim() || sort !== 'newest') {
      if (!indexes.has(category)) {
        const index = await loadIndex(category, signal, fetchRows);
        signal.throwIfAborted();
        indexes.set(category, index);
      }
      const matches = filterIndex(indexes.get(category), search, sort);
      const ids = matches.slice(offset, offset + PAGE_SIZE).map(row => row.id);
      if (!ids.length) return { rows: [], hasMore: false };
      rows = await fetchRows({ category, ids, offset: 0, limit: PAGE_SIZE, signal });
      rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
      hasMore = matches.length > offset + PAGE_SIZE;
    } else {
      rows = await fetchRows({ category, offset, limit: PAGE_SIZE + 1, signal });
      hasMore = rows.length > PAGE_SIZE;
      rows = rows.slice(0, PAGE_SIZE);
    }

    if (!rows.length) return { rows: [], hasMore: false };
    const covers = rows.map(row => pickCovers(row.candidates));
    const images = await fetchPreviewImages(covers.flat().map(item => item.id), signal);
    rows.forEach((row, i) => {
      row.previews = covers[i].map(({ id }) => ({ image_url: images.get(id) })).filter(item => item.image_url);
    });
    return { rows, hasMore };
  };
}
