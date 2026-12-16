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

async function currentProfileId() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error('Authentication required');
  return data.user.id;
}

async function resultOf(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

export async function searchProfiles(username) {
  const term = username.trim();
  if (!term) return [];
  const pattern = term.replace(/[\\_%]/g, '\\$&');
  return resultOf(supabase.from('profiles').select('id, username, display_name')
    .neq('id', await currentProfileId()).ilike('username', '%' + pattern + '%')
    .order('username').limit(10));
}

const friendshipFields = 'id, requester_id, addressee_id, status, created_at, updated_at';

export async function fetchFriendships() {
  const me = await currentProfileId();
  const groups = { friends: [], incoming: [], outgoing: [] };
  const pageSize = 250;
  for (let offset = 0; ; offset += pageSize) {
    const rows = await resultOf(supabase.from('friendships')
      .select(friendshipFields + ', requester:requester_id(id,username,display_name), addressee:addressee_id(id,username,display_name)')
      .or('requester_id.eq.' + me + ',addressee_id.eq.' + me)
      .order('updated_at', { ascending: false }).order('id')
      .range(offset, offset + pageSize - 1));
    for (const { requester, addressee, ...row } of rows) {
      const sent = row.requester_id === me;
      const group = row.status === 'accepted' ? 'friends' : sent ? 'outgoing' : 'incoming';
      groups[group].push({ ...row, profile: sent ? addressee : requester });
    }
    if (rows.length < pageSize) return groups;
  }
}

// RLS limits results to the caller's relationships.
export async function getFriendshipStatus(userId) {
  const me = await currentProfileId();
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(userId)) throw new Error('Invalid profile UUID');
  if (userId.toLowerCase() === me) return null;
  return resultOf(supabase.from('friendships').select(friendshipFields)
    .or('requester_id.eq.' + userId + ',addressee_id.eq.' + userId).maybeSingle());
}

export async function sendFriendRequest(userId) {
  return resultOf(supabase.from('friendships').insert({
    requester_id: await currentProfileId(), addressee_id: userId, status: 'pending'
  }).select(friendshipFields).single());
}

export async function acceptFriendRequest(id) {
  return resultOf(supabase.from('friendships').update({ status: 'accepted' })
    .eq('id', id).eq('addressee_id', await currentProfileId()).eq('status', 'pending')
    .select(friendshipFields).single());
}

async function deleteRelationship(id, participant) {
  const me = await currentProfileId();
  let query = supabase.from('friendships').delete().eq('id', id);
  query = participant ? query.eq(participant, me).eq('status', 'pending')
    : query.eq('status', 'accepted').or('requester_id.eq.' + me + ',addressee_id.eq.' + me);
  return resultOf(query.select('id').single());
}

export const declineFriendRequest = id => deleteRelationship(id, 'addressee_id');
export const cancelFriendRequest = id => deleteRelationship(id, 'requester_id');
export const removeFriend = id => deleteRelationship(id);

export async function fetchFriendsTierlists(options = {}) {
  // PostgREST needs the sort and filter columns in the RPC projection.
  // Both feeds load the actual cards and related items through fetchFeedRows.
  const { signal, indexOnly } = options;
  const query = supabase.rpc('friends_feed').select('id, created_at, category');
  const page = await resultOf(feedPage(query, options));
  if (!page?.length) return [];
  return fetchFeedRows({
    ids: page.map(row => row.id), offset: 0, limit: page.length, indexOnly, signal
  });
}

export function fetchPublicTierlists(options) {
  return fetchFeedRows(options, true);
}

function feedPage(query, { category = 'ALL', offset = 0, limit = 12, ids, signal }) {
  if (category !== 'ALL') query = query.eq('category', category);
  if (ids) query = query.in('id', ids);
  return query.order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + limit - 1).abortSignal(signal);
}

// Only request image URLs after choosing the four covers. Pasted images
// can be large data URLs even when the rest of the item is tiny.
async function fetchFeedRows(options, publicOnly = false) {
  const { indexOnly } = options;
  const fields = `
    id, title, category, visibility, created_at, user_id,
    profiles:user_id (username, display_name),
    tier_items (count),
    likes:tierlist_votes (count)
  `;
  let query = supabase.from('tierlists')
    .select(indexOnly ? fields : fields + ', candidates:tier_items(id, tier, position)')
    .eq('likes.vote', 1);

  if (publicOnly) query = query.eq('is_public', true).or('visibility.eq.public,visibility.is.null');
  else query = query.in('visibility', ['public', 'friends']);
  if (!indexOnly) query = query.not('candidates.image_url', 'is', null).neq('candidates.image_url', '');

  const { data, error } = await feedPage(query, options);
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

export async function createTierlist({ userId, title, category, visibility }) {
  const { data, error } = await supabase
    .from('tierlists')
    .insert({ user_id: userId, title: title.trim(), category,
      ...(visibility && { visibility, is_public: visibility === 'public', allow_comments: false })
    })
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
