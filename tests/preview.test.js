import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseListUrl, setPageMetadata, siteOrigin, siteTitle, siteDescription } from '../src/js/modules/list-url.js';
import { onRequestGet, firstCover, escapeMeta } from '../functions/list/[id].js';

const id = '11111111-2222-3333-4444-555555555555';
const path = '/list/' + id;
const template = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const env = {
  VITE_SUPABASE_URL: 'https://test.invalid', VITE_SUPABASE_ANON_KEY: 'anon',
  ASSETS: { fetch: async url => new Response(template) }
};
const context = { env, params: { id }, request: new Request(siteOrigin + path + '?template=1') };
const row = { id, title: 'Secret <tag> & "$&"', visibility: 'public', is_public: true,
  tier_items: [{ image_url: 'data:image/png;base64,abc' }, { image_url: 'https://img.example/art?a=1&b=2#contain' }] };

test('clean and legacy list URLs preserve template and comparison parameters', () => {
  for (const prefix of ['', '/#', siteOrigin, siteOrigin + '/#']) {
    const route = parseListUrl(prefix + path + '?template=1&compare=other');
    assert.equal(route.id, id);
    assert.equal(route.path, path + '?template=1&compare=other');
    assert.equal(route.params.get('compare'), 'other');
    assert.equal(route.params.get('template'), '1');
  }
  assert.equal(parseListUrl(path + '#/me'), null);
  assert.equal(parseListUrl('/'), null);
});

test('returning home resets page and social metadata', () => {
  const tags = {};
  globalThis.document = { querySelector: key => tags[key] ??= { remove() { delete tags[key]; } } };
  try {
    setPageMetadata(row);
    assert.equal(document.title, row.title + ' — Tier Lists');
    assert.ok(tags['meta[name="description"]'].content.includes(row.title));
    setPageMetadata();
    assert.equal(document.title, siteTitle);
    assert.equal(tags['meta[name="description"]'].content, siteDescription);
    assert.equal(tags['meta[property="og:url"]'].content, siteOrigin + '/');
    assert.equal(tags['meta[property="og:image"]'], undefined);
  } finally { delete globalThis.document; }
});

test('metadata escapes five HTML characters and skips unsafe covers', () => {
  assert.equal(escapeMeta(`&<>"'`), '&amp;&lt;&gt;&quot;&#39;');
  const bad = ['', null, 'data:image/png,abc', 'javascript:alert(1)', '//host/x', 'https://'].map(image_url => ({image_url}));
  assert.equal(firstCover(bad), null);
  assert.equal(firstCover([...bad, {image_url:'http://example.org/a#contain'}]), 'http://example.org/a');
});

test('public preview is canonical, escaped and contains a single set of tags', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json([row]));
  const html = await (await onRequestGet(context)).text();
  const url = request.mock.calls[0].arguments[0];
  assert.equal(url.searchParams.get('is_public'), 'eq.true');
  assert.equal(url.searchParams.get('visibility'), 'eq.public');
  assert.equal(url.searchParams.get('id'), 'eq.' + id);
  assert.equal(html.match(/<title>/g).length, 1);
  assert.equal(html.match(/name="description"/g).length, 1);
  assert.ok(html.includes(escapeMeta(row.title) + ' — Tier Lists'));
  assert.ok(html.includes('property="og:url" content="' + siteOrigin + path + '"'));
  assert.ok(html.includes('https://img.example/art?a=1&amp;b=2"'));
  assert.ok(html.includes('summary_large_image'));
  assert.ok(!html.includes('<tag>'));
});

test('no external cover means summary without og:image', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ ...row, tier_items: row.tier_items.slice(0,1) }]));
  const html = await (await onRequestGet(context)).text();
  assert.match(html, /content="summary"/);
  assert.doesNotMatch(html, /og:image|base64/);
});

test('private, unlisted, friends, missing, inconsistent and failed lookups return the original shell', async t => {
  let rows;
  t.mock.method(globalThis, 'fetch', async () => {
    if (!rows) throw new Error('offline');
    return Response.json(rows);
  });
  for (const visibility of ['private','unlisted','friends',null]) {
    rows = [{ ...row, visibility }];
    assert.equal(await (await onRequestGet(context)).text(), template);
  }
  for (rows of [[{ ...row, is_public: false }], [], null]) {
    assert.equal(await (await onRequestGet(context)).text(), template);
  }
  assert.equal(await (await onRequestGet({ ...context, env: { ASSETS: env.ASSETS } })).text(), template);
});
