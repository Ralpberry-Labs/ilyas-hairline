// A shared haircut: the normal page, with the link preview showing that person's own snapshot.
const SNAPS = 'https://hairline-snaps.alpsstatic.workers.dev/snap/';

export async function onRequestGet({params, request, env}) {
  const id = String(params.id || '');
  if (!/^[A-Za-z0-9]{10}$/.test(id)) return Response.redirect(new URL('/', request.url).toString(), 302);
  const page = await env.ASSETS.fetch(new URL('/', request.url));
  let name = '';
  try {
    const meta = await fetch(SNAPS + id + '?meta', {cf: {cacheTtl: 86400}});
    if (!meta.ok) return Response.redirect(new URL('/', request.url).toString(), 302);
    name = String((await meta.json()).name || '');
  } catch {}
  const image = SNAPS + id + '.jpg';
  const title = name ? `I gave ${name} a haircut` : 'Ilya’s Hairline';
  const set = (value) => ({element(e) { e.setAttribute('content', value); }});
  const out = new HTMLRewriter()
    // The page uses relative asset paths and has no <head> tag, so add the base right after the charset.
    .on('meta[charset]', {element(e) { e.after('<base href="/">', {html: true}); }})
    .on('meta[property="og:image"]', set(image))
    .on('meta[name="twitter:image"]', set(image))
    .on('meta[property="og:image:width"]', set('1200'))
    .on('meta[property="og:image:height"]', set('630'))
    .on('meta[property="og:image:alt"]', set(title))
    .on('meta[property="og:url"]', set(new URL(request.url).origin + '/s/' + id))
    .on('meta[property="og:title"]', set(title))
    .on('meta[name="twitter:title"]', set(title))
    .transform(page);
  const headers = new Headers(out.headers);
  headers.set('Cache-Control', 'public, max-age=300');
  return new Response(out.body, {status: 200, headers});
}
