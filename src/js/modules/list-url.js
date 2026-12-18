export const siteTitle = 'TIER LISTS // PLATFORM';
export const siteDescription = 'Create tier lists, rank your favorites and compare your taste with friends.';
export const siteOrigin = 'https://tierlist-platform.pages.dev';
export const listPath = id => '/list/' + encodeURIComponent(id);
export const listTitle = title => title + ' — Tier Lists';
export const listDescription = title => 'Explore “' + title + '”, rank your favorites and compare with friends.';

export function parseListUrl(input) {
  const url = new URL(input, siteOrigin);
  const legacy = url.hash.startsWith('#/');
  if (legacy && !/^#\/list\//i.test(url.hash)) return null;
  const target = legacy ? new URL(url.hash.slice(1), siteOrigin) : url;
  const match = target.pathname.match(/^\/list\/([0-9a-f-]+)\/?$/i);
  if (!match) return null;
  const id = match[1];
  return { id, path: listPath(id) + target.search, params: target.searchParams };
}

export function setPageMetadata(list) {
  const title = list ? listTitle(list.title) : siteTitle;
  const description = list ? listDescription(list.title) : siteDescription;
  document.title = title;
  document.querySelector('meta[name="description"]').content = description;
  const isPublic = list?.visibility === 'public' && list.is_public === true;
  const canonical = siteOrigin + (isPublic ? listPath(list.id) : '/');
  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (!isPublic || ogUrl.content !== canonical) {
    document.querySelector('meta[property="og:image"]')?.remove();
    document.querySelector('meta[name="twitter:card"]').content = 'summary';
  }
  document.querySelector('meta[property="og:title"]').content = isPublic ? title : siteTitle;
  document.querySelector('meta[property="og:description"]').content = isPublic ? description : siteDescription;
  ogUrl.content = canonical;
}
