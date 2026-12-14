// Reverse proxy: cupcake.xo.je → b.cupcake.gg
// Rewrites all cupcake.gg / b.cupcake.gg references in responses to cupcake.xo.je
// so the client never makes direct requests to cupcake.gg
const UPSTREAM = "https://b.cupcake.gg";
const OWN_HOST = "cupcake.xo.je";

// Content types worth rewriting (text-based)
const REWRITE_TYPES = ["text/html", "text/javascript", "application/javascript",
  "application/json", "text/css", "text/plain"];

function shouldRewrite(contentType) {
  if (!contentType) return false;
  return REWRITE_TYPES.some(t => contentType.includes(t));
}

async function rewriteBody(text) {
  return text
    .replace(/https?:\/\/b\.cupcake\.gg/g, `https://${OWN_HOST}`)
    .replace(/https?:\/\/cupcake\.gg/g, `https://${OWN_HOST}`)
    .replace(/\/\/b\.cupcake\.gg/g, `//${OWN_HOST}`)
    .replace(/\/\/cupcake\.gg/g, `//${OWN_HOST}`)
    .replace(/"b\.cupcake\.gg"/g, `"${OWN_HOST}"`)
    .replace(/"cupcake\.gg"/g, `"${OWN_HOST}"`);
}

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);

  // Serve the loader at root — don't proxy it
  if (url.pathname === "/" || url.pathname === "") {
    return ctx.env.ASSETS.fetch(ctx.request);
  }

  // Static assets served from Pages (our pre-rewritten mirror + local files)
  if (url.pathname === "/loader.svg" || url.pathname === "/payload.html") {
    return ctx.env.ASSETS.fetch(ctx.request);
  }

  // Serve pre-rewritten Next.js static assets from Pages if we have them,
  // otherwise fall through to the proxy (which rewrites on-the-fly)
  if (url.pathname.startsWith("/_next/static/")) {
    const asset = await ctx.env.ASSETS.fetch(ctx.request);
    if (asset.status !== 404) return asset;
    // not in our mirror — fall through to proxy below
  }

  // Everything else → proxy to b.cupcake.gg
  const proxyHeaders = new Headers(ctx.request.headers);
  proxyHeaders.set("host", "b.cupcake.gg");
  proxyHeaders.delete("cf-connecting-ip");
  proxyHeaders.delete("cf-ipcountry");
  proxyHeaders.delete("cf-ray");
  proxyHeaders.delete("cf-visitor");
  proxyHeaders.delete("x-forwarded-for");

  // WebSocket upgrade — tunnel directly, Cloudflare handles the socket bridging
  if (ctx.request.headers.get("upgrade") === "websocket") {
    const wsTarget = new URL(url.pathname + url.search, UPSTREAM);
    wsTarget.protocol = "wss:";
    return fetch(wsTarget.toString(), {
      headers: proxyHeaders,
      method: "GET",
    });
  }

  const target = new URL(url.pathname + url.search, UPSTREAM);
  const req = new Request(target.toString(), {
    method: ctx.request.method,
    headers: proxyHeaders,
    body: ["GET", "HEAD"].includes(ctx.request.method) ? undefined : ctx.request.body,
    redirect: "follow",
  });

  const res = await fetch(req);
  const headers = new Headers(res.headers);

  // Allow framing from blob: origins
  headers.delete("x-frame-options");
  headers.set("access-control-allow-origin", "*");

  const contentType = headers.get("content-type") || "";
  if (shouldRewrite(contentType)) {
    const text = await res.text();
    const rewritten = await rewriteBody(text);
    headers.set("content-length", new TextEncoder().encode(rewritten).length.toString());
    return new Response(rewritten, { status: res.status, headers });
  }

  return new Response(res.body, { status: res.status, headers });
}
