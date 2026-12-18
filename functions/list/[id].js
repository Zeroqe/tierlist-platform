import { listTitle, listDescription, listPath, siteOrigin } from '../../src/js/modules/list-url.js';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeMeta = value => String(value).replace(/[&<>"']/g, char => entities[char]);

export function firstCover(items) {
  for (const { image_url } of items || []) {
    if (typeof image_url !== 'string') continue;
    const raw = image_url.trim().replace(/#contain$/i, '');
    if (!/^https?:\/\//i.test(raw)) continue;
    try {
      const url = new URL(raw);
      if (url.hostname && !url.username && !url.password) return url.href;
    } catch { /* Try the next cover. */ }
  }
  return null;
}

async function publicPreview(env, id) {
  const url = new URL('/rest/v1/tierlists', env.VITE_SUPABASE_URL);
  url.search = new URLSearchParams({
    select: 'id,title,is_public,visibility,tier_items(image_url)',
    id: 'eq.' + id,
    is_public: 'eq.true',
    visibility: 'eq.public',
    'tier_items.image_url': 'ilike.http*',
    'tier_items.order': 'position.asc,id.asc',
    limit: '1'
  });
  const result = await fetch(url, {
    headers: { apikey: env.VITE_SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(3500)
  });
  if (!result.ok) return null;
  const [list] = await result.json();
  if (list?.id !== id || list.is_public !== true || list.visibility !== 'public' || !list.title) return null;
  return { title: list.title, image: firstCover(list.tier_items) };
}

function inject(html, id, preview) {
  const title = escapeMeta(listTitle(preview.title));
  const description = escapeMeta(listDescription(preview.title));
  const canonical = escapeMeta(siteOrigin + listPath(id));
  const tags = [
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:url" content="${canonical}">`,
    '<meta property="og:type" content="website">',
    preview.image && `<meta property="og:image" content="${escapeMeta(preview.image)}">`,
    `<meta name="twitter:card" content="${preview.image ? 'summary_large_image' : 'summary'}">`
  ].filter(Boolean);
  return html.replace(/<title>[^<]*<\/title>|<meta\s+(?:name="(?:description|twitter:card)"|property="og:[^"]+")[^>]*>/gi, '')
    .replace('</head>', () => tags.join('\n') + '\n</head>');
}

export async function onRequestGet({ request, env, params, waitUntil }) {
  const template = await env.ASSETS.fetch(new URL('/', request.url));
  const id = params.id.toLowerCase();
  if (!template.ok || !uuid.test(id) || !env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) return template;
  try {
    // Keep the SPA shell fresh across deployments. Cache only public metadata.
    const cache = globalThis.caches?.default;
    const key = new Request(new URL('/__preview/' + id, request.url));
    const hit = await cache?.match(key);
    const preview = hit ? await hit.json() : await publicPreview(env, id);
    if (!preview) return template;
    if (cache && !hit) {
      const cached = Response.json(preview, { headers: { 'Cache-Control': 'public, max-age=180' } });
      waitUntil(cache.put(key, cached).catch(() => {}));
    }
    const html = inject(await template.clone().text(), id, preview);
    const headers = new Headers(template.headers);
    for (const name of ['content-length', 'content-encoding', 'etag', 'last-modified']) headers.delete(name);
    headers.set('Cache-Control', 'no-store');
    return new Response(html, { headers });
  } catch {
    return template;
  }
}
