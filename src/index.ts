import { resilientCache, workerCache } from "./cache.ts";
import { loadArticle, loadArticleList } from "./content.ts";
import { injectBlogLinks, publicOrigin } from "./layout.ts";
import { canonicalHttpsRedirect, heycatchShortLinkLocation, redirectResponse, temporaryRedirect } from "./redirect.ts";
import { renderBlogIndex, renderBlogPost, renderNotFound, renderSitemap, renderUnavailable } from "./render.ts";
import { matchRoute, type Route } from "./routes.ts";
import type { Env } from "./types.ts";

const HTML_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "public, max-age=120",
  "x-content-type-options": "nosniff",
};

function html(body: string, status: number, cacheControl = HTML_HEADERS["cache-control"]): Response {
  return new Response(body, {
    status,
    headers: {
      ...HTML_HEADERS,
      "cache-control": cacheControl,
    },
  });
}

function asHead(request: Request, response: Response): Response {
  if (request.method !== "HEAD") return response;
  return new Response(null, { status: response.status, headers: response.headers });
}

async function renderHomepage(
  request: Request,
  env: Env,
  cache: ReturnType<typeof resilientCache>,
  origin: string,
): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  const type = asset.headers.get("content-type") ?? "";
  if (asset.status >= 500) return html(renderBlogIndex(null, origin), 200, "no-store");
  if (!asset.ok || !type.includes("text/html")) return asset;

  const original = await asset.text();
  try {
    const articles = await loadArticleList(env.HEYCATCH_API_KEY, cache);
    const body = articles && articles.length > 0 ? injectBlogLinks(original) : original;
    const headers = new Headers(asset.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(body, { status: asset.status, headers });
  } catch {
    const headers = new Headers(asset.headers);
    headers.delete("content-length");
    headers.delete("content-encoding");
    return new Response(original, { status: asset.status, headers });
  }
}

const handler: ExportedHandler<Env> = {
  async fetch(request, env) {
    const origin = publicOrigin(request);
    let route: Route = { type: "blog" };
    try {
      const redirectTo = canonicalHttpsRedirect(request);
      if (redirectTo) return redirectResponse(redirectTo);

      const url = new URL(request.url);
      const shortLink = heycatchShortLinkLocation(url.pathname);
      if (shortLink) return temporaryRedirect(shortLink);

      route = matchRoute(url.pathname);
      const cache = resilientCache(workerCache());

      if (route.type === "asset") {
        const asset = await env.ASSETS.fetch(request);
        if (asset.status >= 500) return html(renderBlogIndex(null, origin), 200, "no-store");
        return asset;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", {
          status: 405,
          headers: { allow: "GET, HEAD", "content-type": "text/plain; charset=utf-8" },
        });
      }

      if (route.type === "home") return asHead(request, await renderHomepage(request, env, cache, origin));

      if (route.type === "blog") {
        const articles = await loadArticleList(env.HEYCATCH_API_KEY, cache);
        const cacheControl = articles && articles.length > 0 ? HTML_HEADERS["cache-control"] : "no-store";
        return asHead(request, html(renderBlogIndex(articles, origin), 200, cacheControl));
      }

      if (route.type === "sitemap") {
        const articles = (await loadArticleList(env.HEYCATCH_API_KEY, cache)) ?? [];
        return asHead(
          request,
          new Response(renderSitemap(articles, origin), {
            status: 200,
            headers: {
              "content-type": "application/xml; charset=utf-8",
              "cache-control": "public, max-age=120",
            },
          }),
        );
      }

      if (route.type === "not-found") {
        const articles = await loadArticleList(env.HEYCATCH_API_KEY, cache);
        return asHead(request, html(renderNotFound(Boolean(articles?.length)), 404, "public, max-age=60"));
      }

      const loaded = await loadArticle(route.slug, env.HEYCATCH_API_KEY, cache);
      if (loaded.kind === "ok") return asHead(request, html(renderBlogPost(loaded.article, origin), 200));
      if (loaded.kind === "not-found") {
        const articles = await loadArticleList(env.HEYCATCH_API_KEY, cache);
        return asHead(request, html(renderNotFound(Boolean(articles?.length)), 404, "no-store"));
      }
      const articles = await loadArticleList(env.HEYCATCH_API_KEY, cache);
      return asHead(request, html(renderUnavailable(Boolean(articles?.length)), 200, "no-store"));
    } catch {
      if (route.type === "sitemap") {
        return new Response(renderSitemap([], origin), {
          status: 200,
          headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-store" },
        });
      }
      if (route.type === "home") {
        try {
          return await env.ASSETS.fetch(request);
        } catch {
          return html(renderBlogIndex(null, origin), 200, "no-store");
        }
      }
      return html(renderBlogIndex(null, origin), 200, "no-store");
    }
  },
};

export default handler;
