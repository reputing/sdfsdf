// Reverse proxy: cupcake.xo.je → b.cupcake.gg
// Linewize sees xo.je, never the actual proxy hostname
const UPSTREAM = "https://b.cupcake.gg";

export async function onRequest(ctx) {
  const url = new URL(ctx.request.url);

  // Serve the loader at root — don't proxy it
  if (url.pathname === "/" || url.pathname === "") {
    return ctx.env.ASSETS.fetch(ctx.request);
  }

  // Static assets (loader.svg, etc.) served from Pages
  if (url.pathname === "/loader.svg" || url.pathname === "/payload.html") {
    return ctx.env.ASSETS.fetch(ctx.request);
  }

  // Everything else → proxy to b.cupcake.gg
  const target = new URL(url.pathname + url.search, UPSTREAM);
  const req = new Request(target.toString(), {
    method: ctx.request.method,
    headers: (() => {
      const h = new Headers(ctx.request.headers);
      h.set("host", "b.cupcake.gg");
      // strip cf headers that expose the real client
      h.delete("cf-connecting-ip");
      h.delete("cf-ipcountry");
      h.delete("cf-ray");
      h.delete("cf-visitor");
      h.delete("x-forwarded-for");
      return h;
    })(),
    body: ["GET", "HEAD"].includes(ctx.request.method) ? undefined : ctx.request.body,
    redirect: "follow",
  });

  const res = await fetch(req);
  const headers = new Headers(res.headers);

  // Allow framing from blob: origins
  headers.delete("x-frame-options");
  headers.set("access-control-allow-origin", "*");

  return new Response(res.body, { status: res.status, headers });
}
