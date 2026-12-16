import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);

export async function getCurrentUser() {
  const { data } = await supabase.auth.getUser();
  return data?.user || null;
}

export async function signUpWithEmail(email, password, username) {
  const clean = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        preferred_username: clean || undefined,
        name: username.trim()
      }
    }
  });
  if (error) throw error;
  return data;
}

export async function signInWithEmail(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// Only request image URLs after choosing the four covers. Pasted images
// can be large data URLs even when the rest of the item is tiny.
export async function fetchPublicTierlists({ category, offset, limit, ids, indexOnly = false, signal }) {
  const fields = `
    id, title, category,
    profiles:user_id (username, display_name),
    tier_items (count),
    likes:tierlist_votes (count)
  `;
  let query = supabase.from('tierlists')
    .select(indexOnly ? fields : fields + ', candidates:tier_items(id, tier, position)')
    .eq('is_public', true)
    .or('visibility.eq.public,visibility.is.null')
    .eq('likes.vote', 1)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });

  if (category !== 'ALL') query = query.eq('category', category);
  if (ids) query = query.in('id', ids);
  if (!indexOnly) query = query.not('candidates.image_url', 'is', null).neq('candidates.image_url', '');

  const { data, error } = await query.range(offset, offset + limit - 1).abortSignal(signal);
  if (error) throw error;
  return data || [];
}

export async function fetchPreviewImages(ids, signal) {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('tier_items')
    .select('id, image_url').in('id', ids).abortSignal(signal);
  if (error) throw error;
  return new Map(data.map(({ id, image_url }) => [id, image_url]));
}

export async function fetchLikedTierlists(userId) {
  const { data, error } = await supabase
    .from('tierlist_votes')
    .select(`
      tierlist_id,
      tierlists:tierlist_id (
        id, title, category, is_public, created_at, user_id,
        profiles:user_id ( username, display_name ),
        tier_items ( image_url, tier, position ),
        tierlist_votes ( vote )
      )
    `)
    .eq('user_id', userId)
    .eq('vote', 1);

  if (error) throw error;
  return (data || []).map((row) => row.tierlists).filter(Boolean);
}

export async function createTierlist({ userId, title, category }) {
  const { data, error } = await supabase
    .from('tierlists')
    .insert({ user_id: userId, title: title.trim(), category })
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function deleteTierlist(id) {
  const { error } = await supabase.from('tierlists').delete().eq('id', id);
  if (error) throw error;
}

export async function fetchTierlistDetails(id) {
  const [listRes, itemsRes, votesRes, commentsRes] = await Promise.all([
    supabase
      .from('tierlists')
      .select('*, profiles:user_id ( username, display_name )')
      .eq('id', id)
      .single(),
    supabase
      .from('tier_items')
      .select('*')
      .eq('tierlist_id', id)
      .order('position', { ascending: true }),
    supabase
      .from('tierlist_votes')
      .select('user_id, vote')
      .eq('tierlist_id', id),
    supabase
      .from('tierlist_comments')
      .select('id, body, created_at, user_id, profiles:user_id ( username, display_name )')
      .eq('tierlist_id', id)
      .order('created_at', { ascending: true })
  ]);

  if (listRes.error) throw listRes.error;
  if (itemsRes.error) throw itemsRes.error;

  return {
    list: listRes.data,
    items: itemsRes.data || [],
    votes: votesRes.data || [],
    comments: commentsRes.data || []
  };
}

export function extractTierlistId(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;

  const queryPart = raw.includes('?') ? raw.slice(raw.indexOf('?') + 1) : '';
  if (queryPart) {
    const params = new URLSearchParams(queryPart);
    const paramVal =
      params.get('compare') || params.get('vs') || params.get('list') || params.get('id');
    if (paramVal) {
      const paramUuid = paramVal.match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
      );
      if (paramUuid) return paramUuid[0].toLowerCase();
    }
  }

  const uuidMatch = raw.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  );
  if (uuidMatch) return uuidMatch[0].toLowerCase();

  return null;
}

export async function fetchTierlistForCompare(id) {
  const [listRes, itemsRes] = await Promise.all([
    supabase
      .from('tierlists')
      .select('*, profiles:user_id ( username, display_name )')
      .eq('id', id)
      .single(),
    supabase
      .from('tier_items')
      .select('*')
      .eq('tierlist_id', id)
      .order('position', { ascending: true })
  ]);

  if (listRes.error) throw listRes.error;
  if (itemsRes.error) throw itemsRes.error;

  return {
    list: listRes.data,
    items: itemsRes.data || []
  };
}

export async function upsertTierItem(payload) {
  if (payload.id) {
    const { id, ...fields } = payload;
    const { data, error } = await supabase
      .from('tier_items')
      .update(fields)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return data;
  } else {
    const { data, error } = await supabase
      .from('tier_items')
      .insert(payload)
      .select()
      .single();
    if (error) throw error;
    return data;
  }
}

export async function deleteTierItem(id) {
  const { error } = await supabase.from('tier_items').delete().eq('id', id);
  if (error) throw error;
}

export async function saveItemsOrder(updates) {
  await Promise.all(
    updates.map(({ id, tier, position }) =>
      supabase.from('tier_items').update({ tier, position }).eq('id', id)
    )
  );
}

export async function toggleVote({ userId, tierlistId, currentVote, targetVote }) {
  if (currentVote === targetVote) {
    const { error } = await supabase
      .from('tierlist_votes')
      .delete()
      .eq('user_id', userId)
      .eq('tierlist_id', tierlistId);
    if (error) throw error;
    return 0;
  } else {
    const { error } = await supabase
      .from('tierlist_votes')
      .upsert({ user_id: userId, tierlist_id: tierlistId, vote: targetVote });
    if (error) throw error;
    return targetVote;
  }
}

export async function addComment({ userId, tierlistId, body }) {
  const { error } = await supabase
    .from('tierlist_comments')
    .insert({ user_id: userId, tierlist_id: tierlistId, body: body.trim() });
  if (error) throw error;
}

export async function deleteComment(id) {
  const { error } = await supabase.from('tierlist_comments').delete().eq('id', id);
  if (error) throw error;
}