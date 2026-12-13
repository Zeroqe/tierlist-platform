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

export async function fetchPublicTierlists() {
  const { data, error } = await supabase
    .from('tierlists')
    .select(`
      id, title, category, is_public, created_at, user_id,
      profiles:user_id ( username, display_name ),
      tier_items ( image_url, tier, position ),
      tierlist_votes ( vote )
    `)
    .eq('is_public', true)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return data || [];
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
    .from('comments')
    .insert({ user_id: userId, tierlist_id: tierlistId, body: body.trim() });
  if (error) throw error;
}

export async function deleteComment(id) {
  const { error } = await supabase.from('comments').delete().eq('id', id);
  if (error) throw error;
}