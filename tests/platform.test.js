import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// Supply Vite's public configuration locally. All requests stay in this process.
registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (!url.endsWith('/src/js/supabase.js') && !url.endsWith('/src/js/mediaSearch.js')) return result;
    return { ...result, source: `import.meta.env = {
      VITE_SUPABASE_URL: 'https://test.invalid', VITE_SUPABASE_ANON_KEY: 'test'
    };\n${result.source}` };
  }
});

const app = { querySelectorAll: () => [], querySelector: () => null };
const toast = { classList: { remove() {} } };
globalThis.document = {
  getElementById: id => ({ app, saveStatusToast: toast })[id],
};
const storage = new Map();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key)
} });
const requests = [];
let emptyFriends = false;
let failUpload = false;
globalThis.fetch = async (input, options) => {
  const { pathname, searchParams: params } = new URL(input);
  requests.push({ pathname, params, method: options.method, body: options.body });
  if (pathname.endsWith('/tierlists') && ['POST', 'PATCH'].includes(options.method)) {
    return Response.json({ id: 'uploaded' });
  }
  if (options.method === 'POST' && pathname.endsWith('/tier_items')) {
    return failUpload ? Response.json({ message: 'Failed' }, { status: 400 }) : new Response(null, { status: 201 });
  }
  if (options.method === 'DELETE') return new Response(null, { status: 204 });
  if (pathname.endsWith('/rpc/friends_feed') && emptyFriends) return Response.json([]);
  if (options.method === 'PATCH') return new Response(null, { status: 204 });
  const ids = params.get('id')?.slice(4, -1).split(',').map(Number);
  if (pathname.endsWith('/tier_items')) {
    return Response.json(ids.map(id => ({ id, image_url: 'cover-' + id + '#contain' })));
  }
  const offset = Number(params.get('offset'));
  const rows = Array.from({ length: 14 }, (_, id) => ({
    id, title: 'Title ' + id, profiles: { username: 'Author' + id },
    likes: [{ count: id }], tier_items: [{ count: 20 - id }],
    candidates: ['D', 'A', 'S', 'A', 'B'].map((tier, i) => ({ id: id * 5 + i, tier, position: i }))
  }));
  return Response.json(rows.filter(row => !ids || ids.includes(row.id))
    .slice(offset, offset + Number(params.get('limit'))));
};

const { createFeedLoader } = await import('../src/js/modules/feed-data.js');
const { buildTierlistCardsHtml } = await import('../src/js/modules/cards.js');
const { state } = await import('../src/js/modules/store.js');
const { renderListBoard } = await import('../src/js/modules/board.js');
const { bindDragAndDrop } = await import('../src/js/modules/drag-and-drop.js');
const filters = { category: 'ALL', sort: 'newest', search: '' };
const { signal } = new AbortController();

test('newest feed loads only four covers per card and numbers subsequent pages', async () => {
  const load = createFeedLoader();
  const first = await load(filters, 0, signal);
  assert.equal(first.rows.length, 12);
  assert.equal(first.hasMore, true);
  assert.equal(requests[0].params.get('limit'), '13');
  assert.equal(requests[0].params.get('likes.vote'), 'eq.1');
  assert.doesNotMatch(requests[0].params.get('select'), /image_url|\*/);
  assert.equal(requests[1].params.get('id').split(',').length, 48);
  assert.deepEqual(first.rows[0].previews.map(item => item.image_url),
    [2, 1, 3, 4].map(id => 'cover-' + id + '#contain'));
  const last = await load(filters, 12, signal);
  assert.equal(last.hasMore, false);
  assert.equal(last.rows.length, 2);
  const html = buildTierlistCardsHtml(last.rows, 12);
  assert.match(html, /#13/);
  assert.match(html, /♥ 12/);
  assert.match(html, /loading="lazy"/);
  assert.doesNotMatch(html, /#contain/);
});

test('feed search and sorting include results beyond the first page', async () => {
  const load = createFeedLoader();
  const first = async overrides => (await load({ ...filters, ...overrides }, 0, signal)).rows[0].id;
  assert.equal(await first({ sort: 'top' }), 13);
  assert.equal(await first({ sort: 'items' }), 0);
  assert.equal(await first({ search: 'AUTHOR12' }), 12);
  assert.equal(await first({ search: 'Title 13' }), 13);
});

test('friends feed projects RPC sort and filter columns and loads Community previews', async () => {
  const community = requests.length;
  const games = { ...filters, category: 'Games' };
  await createFeedLoader()(games, 12, signal);
  const start = requests.length;
  const page = await createFeedLoader(true)(games, 12, signal);
  assert.match(requests[start].pathname, /rpc\/friends_feed$/);
  assert.equal(requests[start].params.has('is_public'), false);
  const rpc = requests[start].params;
  assert.equal(rpc.get('select'), 'id,created_at,category');
  assert.equal(rpc.get('category'), 'eq.Games');
  assert.equal(rpc.get('order'), requests[community].params.get('order'));
  assert.equal(rpc.get('order'), 'created_at.desc,id.desc');
  assert.equal(requests[start].params.has('candidates.image_url'), false);
  const lists = requests[start + 1];
  assert.ok(lists.pathname.endsWith('/tierlists'));
  assert.equal(lists.params.get('select'), requests[community].params.get('select'));
  assert.equal(lists.params.get('order'), requests[community].params.get('order'));
  assert.equal(lists.params.get('visibility'), 'in.(public,friends)');
  assert.equal(lists.params.get('id'), 'in.(12,13)');
  assert.equal(lists.params.get('offset'), '0');
  assert.ok(requests[start + 2].pathname.endsWith('/tier_items'));
  assert.deepEqual(page.rows[0].previews.map(item => item.image_url),
    [62, 61, 63, 64].map(id => 'cover-' + id + '#contain'));
  assert.equal(page.rows.length, 2);
  assert.equal(page.hasMore, false);
  const html = buildTierlistCardsHtml([{ ...page.rows[0], visibility: 'friends' }]);
  assert.match(html, /Friends only/);
});

test('empty friends feed skips lists and covers', async t => {
  emptyFriends = true;
  t.after(() => { emptyFriends = false; });
  const start = requests.length;
  const { fetchFriendsTierlists } = await import('../src/js/supabase.js');
  assert.deepEqual(await fetchFriendsTierlists(), []);
  assert.deepEqual(await createFeedLoader(true)(filters, 0, signal), { rows: [], hasMore: false });
  assert.equal(requests.length - start, 2);
});

test('taste match averages duplicate ratings and skips unranked items', async () => {
  const { tasteMatch } = await import('../src/js/modules/friends.js');
  const list = (user_id, title, tier) => ({ user_id, tier_items: [{ title, tier }] });
  const mine = [list('me', 'Game', 'S'), list('me', ' GAME ', 'D')];
  assert.equal(tasteMatch([...mine, list('friend', 'game', 'A')], 'me'), 75);
  assert.equal(tasteMatch([...mine, list('friend', 'game', 'UNRANKED')], 'me'), null);
});

test('board retains contain fitting and lazy images', () => {
  globalThis.window = { matchMedia: () => ({ matches: false }), innerWidth: 1024 };
  state.activeListState = {
    list: { id: 'list', title: 'Example' }, selectedGenre: 'ALL', votes: [],
    items: [{ id: 'item', title: 'Poster', image_url: 'poster.jpg#contain', tier: 'S', position: 1 }]
  };
  renderListBoard();
  assert.match(app.innerHTML, /tier-item is-landscape/);
  assert.match(app.innerHTML, /data-orig="poster.jpg"/);
  assert.match(app.innerHTML, /loading="lazy"/);
  assert.doesNotMatch(app.innerHTML, /--bg-url/);
});

test('compact rows distinguish clean and blind boards from filtered or empty lists', () => {
  const items = Array.from({ length: 15 }, (_, id) => ({ id, title: 'Game ' + id, tier: 'UNRANKED' }));
  const board = { list: { id: 'list', title: 'Example' }, selectedGenre: 'ALL', votes: [], items };
  state.activeListState = board;
  renderListBoard();
  assert.match(app.innerHTML, /board-view--compact/);
  assert.match(app.innerHTML, /Clean template/);
  assert.ok(app.innerHTML.indexOf('tier-board') < app.innerHTML.indexOf('unranked-pool'));
  board.list.id = 'draft-abc';
  renderListBoard();
  assert.match(app.innerHTML, /Drag cards into tiers/);
  items[0].tier = 'S';
  board.boardSearch = 'Game 1';
  renderListBoard();
  assert.doesNotMatch(app.innerHTML, /board-view--compact/);
  board.boardSearch = '';
  board.spoilerFreeMode = true;
  renderListBoard();
  assert.match(app.innerHTML, /board-view--compact/);
  assert.equal(app.innerHTML.match(/data-item-id=/g).length, 15);
  board.items = [];
  renderListBoard();
  assert.doesNotMatch(app.innerHTML, /board-view--compact/);
});

test('demo uses the pinned board, detects ratings and starts all 15 games in the pool', async t => {
  const { DEMO_LIST_ID, loadDemo } = await import('../src/js/modules/feed.js');
  const { prepareDraft, fetchTierlistDetails } = await import('../src/js/modules/drafts.js');
  assert.equal(DEMO_LIST_ID, '875183ea-e63a-4264-9574-8f68de173988');
  const list = { id: DEMO_LIST_ID, title: 'Co-op', is_public: true, visibility: 'public' };
  const items = Array.from({ length: 15 }, (_, i) => ({ title: 'Game ' + i, tier: 'UNRANKED' }));
  const { supabase } = await import('../src/js/supabase.js');
  t.mock.method(supabase.rest, 'fetch', async input => {
    const url = new URL(input);
    const cards = url.pathname.endsWith('/tier_items');
    if (url.searchParams.get(cards ? 'tierlist_id' : 'id') !== 'eq.' + DEMO_LIST_ID) return Response.error();
    return Response.json(cards ? items : list);
  });
  t.after(() => storage.clear());
  assert.equal((await loadDemo()).template, false);
  items[0].tier = 'S';
  const demo = await loadDemo();
  assert.equal(demo.template, true);
  const draft = await fetchTierlistDetails(prepareDraft(demo.list, demo.items));
  assert.equal(draft.items.length, 15);
  assert.ok(draft.items.every(item => item.tier === 'UNRANKED'));
  list.visibility = 'private';
  assert.equal(await loadDemo(), null);
  assert.equal(await loadDemo(''), null);
});

test('guest ranking stays local, resumes and uploads only the selected draft', async t => {
  const drafts = await import('../src/js/modules/drafts.js');
  const { cloneCurrentTierlist } = await import('../src/js/modules/list-settings.js');
  const before = requests.length;
  const original = { list: { id: 'abcd', category: 'Games', title: 'Source', visibility: 'public' },
    items: [{ id: 'old', title: 'Poster', image_url: 'pic#contain', tier: 'D', reason: 'spoiler' }] };
  state.activeListState = original;
  window.location = { hash: '' };
  t.after(() => { state.currentUser = null; storage.clear(); failUpload = false; });
  await cloneCurrentTierlist(true);
  assert.equal(window.location.hash, '#/draft/draft-abcd');
  const id = 'draft-abcd';
  const board = await drafts.fetchTierlistDetails(id);
  assert.equal(board.items[0].tier, 'UNRANKED');
  assert.equal(board.items[0].reason, undefined);
  assert.equal(board.list.compareSource, original.list.id);
  state.activeListState = { ...board, selectedGenre: 'ALL', compareSource: board.list.compareSource };
  renderListBoard();
  assert.match(app.innerHTML, /id="compareSourceBtn"/);
  assert.match(app.innerHTML, /id="exportPngBtn"/);
  assert.match(app.innerHTML, /data-save-draft="public"/);
  assert.doesNotMatch(app.innerHTML, /id="likeBtn"/);
  board.items[0].tier = 'S';
  await drafts.saveItemsOrder(board.items);
  drafts.startDraft(original.list, original.items);
  assert.equal((await drafts.fetchTierlistDetails(id)).items[0].tier, 'S');
  drafts.startDraft({ title: 'New', category: 'Games' });
  const other = window.location.hash.split('/').pop();
  await drafts.upsertTierItem({ tierlist_id: other, title: 'New card', tier: 'A', position: 1 });
  assert.equal((await drafts.fetchTierlistDetails(other)).items.length, 1);
  assert.equal(requests.length, before);
  state.currentUser = { id: 'me' };
  failUpload = true;
  await assert.rejects(drafts.transferDraft(id, 'public'));
  assert.equal(requests.at(-1).method, 'DELETE');
  assert.ok(drafts.hasDraft(id));
  failUpload = false;
  assert.equal(await drafts.transferDraft(id, 'public'), 'uploaded');
  assert.equal(JSON.parse(requests.at(-3).body).visibility, 'private');
  const [card] = JSON.parse(requests.at(-2).body);
  assert.equal(card.tier, 'S');
  assert.equal(card.image_url, 'pic#contain');
  assert.equal(card.tierlist_id, 'uploaded');
  assert.equal(JSON.parse(requests.at(-1).body).is_public, true);
  assert.ok(!drafts.hasDraft(id) && drafts.hasDraft(other));
});

test('mouse and touch flush the final move, save only changes and retain undo', async t => {
  const events = {};
  const existingUpdates = requests.filter(r => r.method === 'PATCH').length;
  const classList = { add() {}, remove() {} };
  const card = {
    classList, isConnected: true, dataset: { itemId: '1' }, nextElementSibling: null,
    addEventListener(name, fn) { events[name] = fn; }
  };
  let inserts = 0;
  const zones = ['S', 'A', 'B'].map(tierDropzone => ({
    dataset: { tierDropzone },
    querySelector: () => null,
    querySelectorAll(selector) {
      if (selector !== '.tier-item') return [];
      if (tierDropzone === 'B') return [{ dataset: { itemId: '2' } }];
      return card.parentElement === this ? [card] : [];
    },
    insertBefore(el) { inserts++; el.parentElement = this; }
  }));
  card.parentElement = zones[0];
  const target = {
    classList, querySelector: () => zones[1],
    addEventListener(name, fn) { events[name] = fn; }
  };
  app.querySelectorAll = selector => ({
    '.tier-item': [card], '.tier-row, .unranked-pool': [target], '[data-tier-dropzone]': zones
  })[selector] || [];
  state.activeListState = { items: [
    { id: 1, tier: 'S', position: 1 }, { id: 2, tier: 'B', position: 1 }
  ] };
  const frames = [];
  globalThis.requestAnimationFrame = fn => frames.push(fn);
  globalThis.cancelAnimationFrame = () => frames.pop();
  document.elementFromPoint = () => ({ closest: () => target });
  let blocked = false;
  bindDragAndDrop(() => { blocked = true; });
  const event = { preventDefault() {}, clientX: 20, clientY: 40 };
  events.dragstart({});
  frames.shift()();
  events.dragover(event);
  events.dragover(event);
  assert.equal(frames.length, 1);
  await events.dragend();
  assert.equal(inserts, 1);
  assert.equal(state.lastMoveSnapshot[0].tier, 'S');
  assert.equal(state.activeListState.items[0].tier, 'A');
  assert.equal(requests.filter(r => r.method === 'PATCH').length - existingUpdates, 1);

  target.querySelector = () => zones[0];
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
    if (ms === 220) callback();
  });
  events.touchstart({ touches: [event] });
  events.touchmove({ touches: [event], preventDefault() {} });
  await events.touchend();
  assert.equal(blocked, true);
  assert.equal(state.lastMoveSnapshot[0].tier, 'A');
  assert.equal(state.activeListState.items[0].tier, 'S');
  assert.equal(requests.filter(r => r.method === 'PATCH').length - existingUpdates, 2);
});
