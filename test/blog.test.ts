import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FRESH_MS, memoryCache, STALE_MS, type JsonCache } from "../src/cache.ts";
import { loadArticle, loadArticleList } from "../src/content.ts";
import { fetchAllArticles, fetchArticle, type FetchLike } from "../src/heycatch.ts";
import handler from "../src/index.ts";
import { GOOGLE_TAG, HEYCATCH_TAG, injectBlogLinks, PRO_ORIGIN, publicOrigin, SITE_ORIGIN } from "../src/layout.ts";
import { formatDate, formatMeta, jsonLdScript, renderBlogIndex, renderBlogPost, renderNotFound, renderSitemap, renderUnavailable } from "../src/render.ts";
import { matchRoute } from "../src/routes.ts";
import { prepareContent, sanitizeHtml } from "../src/sanitize.ts";
import type { Article, ArticleSummary, Env } from "../src/types.ts";

const KEY = "hck_lv_test_key_should_not_leak";

function summary(overrides: Partial<ArticleSummary> = {}): ArticleSummary {
  return {
    id: "1",
    slug: "plan-a-practice",
    title: "How to plan a practice",
    meta_description: "SECRET_EXCERPT_DO_NOT_RENDER",
    published: "2026-10-14",
    updated: "2026-10-15",
    read_time: 6,
    language: "en",
    featured_image: "",
    hero_image_url: "",
    keywords: ["practice"],
    ...overrides,
  };
}

function article(overrides: Partial<Article> = {}): Article {
  return {
    ...summary(),
    content_html: `<h2>Key takeaways</h2><ul><li>Keep it short</li><li>Name the skill</li></ul><h2 id="station-plan">Station plan</h2><p>Rotate every eight minutes.</p><h2 id="faq">FAQ</h2><h3>How long?</h3><p>Ninety minutes.</p>`,
    jsonLd: { "@type": "BlogPosting", headline: "How to plan a practice" },
    ...overrides,
  };
}

test("sanitizer strips active content and keeps heading ids", () => {
  const clean = sanitizeHtml(
    `<h2 id="station-plan">Station plan</h2><p onclick="alert(1)">Hi <script>alert(1)</script><a href="javascript:alert(1)">bad</a><a href="https://example.com/drill">good</a></p><iframe src="https://evil.test"></iframe><img src="x" onerror="alert(1)"><h1>Only one title</h1>`,
  );
  assert.match(clean, /id="station-plan"/);
  assert.equal(clean.toLowerCase().includes("script"), false);
  assert.equal(clean.toLowerCase().includes("javascript"), false);
  assert.equal(clean.toLowerCase().includes("onclick"), false);
  assert.equal(clean.toLowerCase().includes("iframe"), false);
  assert.equal(clean.toLowerCase().includes("<img"), false);
  assert.match(clean, /href="https:\/\/example\.com\/drill"/);
  assert.match(clean, /<h2>Only one title<\/h2>/);
  assert.equal(clean.includes("<h1"), false);
});

test("sanitizer keeps text when a wrapper is broken out of", () => {
  const clean = sanitizeHtml(`</div><script>alert(1)</script><p>Safe &amp; sound</p>`);
  assert.equal(clean.toLowerCase().includes("script"), false);
  assert.match(clean, /Safe &amp; sound/);
});

test("table of contents follows key takeaways and skips the faq id", () => {
  const html = prepareContent(article().content_html);
  const takeaways = html.indexOf("Key takeaways");
  const toc = html.indexOf("Table of contents");
  const station = html.indexOf('id="station-plan"');
  assert.ok(takeaways < toc && toc < station);
  assert.match(html, /href="#station-plan"/);
  assert.equal(html.includes('href="#faq"'), false);
  assert.match(html, /<li><a href="#station-plan">Station plan<\/a><\/li>/);
});

test("table of contents sits above the body when there are no takeaways", () => {
  const html = prepareContent(`<h2 id="warm-up">Warm up</h2><p>Jog the foul line.</p>`);
  assert.ok(html.indexOf("Table of contents") < html.indexOf('id="warm-up"'));
});

test("table of contents is omitted when no heading has an id", () => {
  const html = prepareContent(`<h2>Key takeaways</h2><ul><li>One</li></ul><p>No sections.</p>`);
  assert.equal(html.includes("Table of contents"), false);
});

test("index lists title, date, and read time only", () => {
  const html = renderBlogIndex([summary(), summary({ slug: "second", title: "Second post", published: "2026-11-02", read_time: 3 })]);
  assert.match(html, /href="\/blog\/plan-a-practice"/);
  assert.match(html, /How to plan a practice/);
  assert.match(html, /October 14, 2026 · 6 min read/);
  assert.match(html, /November 2, 2026 · 3 min read/);
  assert.equal(html.includes("SECRET_EXCERPT_DO_NOT_RENDER"), false);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.practiceos\.info\/blog"/);
  assert.match(html, /<a href="\/blog" aria-current="page">Blog<\/a>/);
});

test("empty and failed lists render a 200-style empty state", () => {
  for (const html of [renderBlogIndex([]), renderBlogIndex(null)]) {
    assert.match(html, /No articles yet/);
    assert.equal(html.includes('href="/blog"'), false);
  }
});

test("post page seo, cta, and hidden meta description", () => {
  const post = article({
    language: "de",
    jsonLd: { headline: "</script><script>alert(1)</script>" },
    hero_image_url: "https://cdn.example.com/hero.jpg",
  });
  const html = renderBlogPost(post);
  assert.equal([...html.matchAll(/<h1/g)].length, 1);
  assert.match(html, /<title>How to plan a practice<\/title>/);
  assert.match(html, /<meta name="description" content="SECRET_EXCERPT_DO_NOT_RENDER"/);
  assert.match(html, /<meta property="og:type" content="article"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.practiceos\.info\/blog\/plan-a-practice"/);
  assert.match(html, /https:\/\/practiceos\.pro\/signup/);
  assert.match(html, /Ready to coach smarter/);
  const articleHtml = html.split("<article")[1] ?? "";
  assert.equal(articleHtml.includes("SECRET_EXCERPT_DO_NOT_RENDER"), false);
  assert.match(html, /lang="de"/);
  assert.equal(html.includes("</script><script>"), false);
  assert.match(html, /\\u003c\/script>/);
  assert.match(html, /src="https:\/\/cdn\.example\.com\/hero\.jpg"/);
  assert.equal(html.includes(KEY), false);
});

test("rtl languages set dir and english does not add a lang attribute", () => {
  const arabic = renderBlogPost(article({ language: "ar" }));
  assert.match(arabic, /lang="ar"/);
  assert.match(arabic, /dir="rtl"/);
  const english = renderBlogPost(article({ language: "en-US" }));
  const articleTag = english.match(/<article[^>]*>/)?.[0] ?? "";
  assert.equal(articleTag.includes("lang="), false);
  assert.equal(articleTag.includes("dir="), false);
});

function readJsonLd(script: string): Record<string, unknown> {
  return JSON.parse(script.replace(/^<script type="application\/ld\+json">/, "").replace(/<\/script>$/, "")) as Record<string, unknown>;
}

test("json-ld gains the canonical url when the payload has none", () => {
  const canonical = `${SITE_ORIGIN}/blog/plan-a-practice`;
  const script = jsonLdScript({ "@type": "BlogPosting" }, canonical);
  const data = readJsonLd(script);
  assert.equal(data.url, canonical);
  assert.equal(data.mainEntityOfPage, canonical);
  assert.equal(jsonLdScript({}, canonical), "");
  assert.equal(jsonLdScript(null, canonical), "");
});

test("json-ld urls on our hosts follow the request origin", () => {
  const canonical = `${PRO_ORIGIN}/blog/plan-a-practice`;
  const script = jsonLdScript(
    {
      "@type": "BlogPosting",
      url: `${SITE_ORIGIN}/blog/plan-a-practice`,
      mainEntityOfPage: "https://www.practiceos.pro/blog/plan-a-practice",
    },
    canonical,
  );
  const data = readJsonLd(script);
  assert.equal(data.url, canonical);
  assert.equal(data.mainEntityOfPage, canonical);

  const external = readJsonLd(jsonLdScript({ "@type": "BlogPosting", url: "https://example.com/post" }, canonical));
  assert.equal(external.url, "https://example.com/post");
  assert.equal(external.mainEntityOfPage, undefined);
});

test("canonical, open graph, and sitemap use the request origin", () => {
  const index = renderBlogIndex([summary()], PRO_ORIGIN);
  assert.match(index, /<link rel="canonical" href="https:\/\/practiceos\.pro\/blog"/);
  assert.match(index, /<meta property="og:url" content="https:\/\/practiceos\.pro\/blog"/);

  const post = renderBlogPost(article(), PRO_ORIGIN);
  assert.match(post, /<link rel="canonical" href="https:\/\/practiceos\.pro\/blog\/plan-a-practice"/);
  assert.match(post, /<meta property="og:url" content="https:\/\/practiceos\.pro\/blog\/plan-a-practice"/);
  assert.equal(readJsonLd(post.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/)?.[0] ?? "").url, `${PRO_ORIGIN}/blog/plan-a-practice`);

  const xml = renderSitemap([summary()], PRO_ORIGIN);
  assert.match(xml, /<loc>https:\/\/practiceos\.pro\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/practiceos\.pro\/blog<\/loc>/);
  assert.match(xml, /<loc>https:\/\/practiceos\.pro\/blog\/plan-a-practice<\/loc>/);
  assert.equal(xml.includes("practiceos.info"), false);

  const rejected = renderSitemap([summary()], "https://evil.example");
  assert.match(rejected, /<loc>https:\/\/www\.practiceos\.info\/blog\/plan-a-practice<\/loc>/);
  assert.equal(rejected.includes("evil.example"), false);
});

test("public origin follows an allow-listed host", () => {
  const info = SITE_ORIGIN;
  const pro = PRO_ORIGIN;
  const cases: Array<[string, Record<string, string> | undefined, string]> = [
    ["https://practiceos.pro/blog", undefined, pro],
    ["https://www.practiceos.pro/blog/", undefined, pro],
    ["https://www.practiceos.info/blog", undefined, info],
    ["https://practiceos.info/blog", undefined, info],
    ["https://localhost:8787/blog", undefined, info],
    ["https://practiceos-marketing.workers.dev/blog", { host: "practiceos-marketing.workers.dev" }, info],
    ["https://www.practiceos.info/blog", { "x-forwarded-host": "practiceos.pro", host: "www.practiceos.info" }, pro],
    ["https://www.practiceos.info/sitemap.xml", { "x-forwarded-host": "www.practiceos.pro:443", host: "www.practiceos.info" }, pro],
    ["https://www.practiceos.info/blog", { "x-forwarded-host": "PracticeOS.pro.", host: "www.practiceos.info" }, pro],
    ["https://example.test/blog", { "x-forwarded-host": "not-pro.example", host: "practiceos.pro" }, pro],
    ["https://www.practiceos.info/blog", { "x-forwarded-host": "evil.example, practiceos.pro", host: "www.practiceos.info" }, info],
    ["https://www.practiceos.info/blog", { "x-forwarded-host": "practiceos.pro, evil.example" }, pro],
  ];
  for (const [url, headers, expected] of cases) {
    assert.equal(publicOrigin(new Request(url, headers ? { headers } : undefined)), expected, `${url} ${JSON.stringify(headers ?? {})}`);
  }
});

test("unknown slug is a not-found page", () => {
  const html = renderNotFound(true);
  assert.match(html, /Page not found/);
  assert.match(html, /noindex/);
  assert.match(html, /href="\/blog"/);
});

function assertGoogleTagOnce(html: string): void {
  const head = html.indexOf("<head>");
  assert.equal(html.slice(head, head + "<head>\n".length + GOOGLE_TAG.length), `<head>\n${GOOGLE_TAG}`);
  assert.equal(html.split(GOOGLE_TAG).length, 2);
  assert.equal(html.match(/GTM-5FKPDRSF/g)?.length, 1);
}

test("google tag is once, immediately after the opening head tag", () => {
  const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const html of [
    home,
    injectBlogLinks(home),
    renderBlogIndex([summary()]),
    renderBlogIndex([]),
    renderBlogIndex(null),
    renderBlogPost(article()),
    renderNotFound(true),
    renderNotFound(false),
    renderUnavailable(true),
    renderUnavailable(false),
  ]) {
    assertGoogleTagOnce(html);
  }
  const xml = renderSitemap([summary()]);
  assert.equal(xml.includes("GTM-5FKPDRSF"), false);
  assert.equal(xml.includes("googletagmanager"), false);
});

test("heycatch tag is the pinned no-build init for this landing site", () => {
  assert.match(HEYCATCH_TAG, /^<script type="module">/);
  assert.match(HEYCATCH_TAG, /from "https:\/\/esm\.sh\/@heycatch\/sdk@0\.8\.5"/);
  assert.match(HEYCATCH_TAG, /projectKey: "hck_pk_M4zroAL5H29L3WMUWf7NaiPJm7iPPUq6"/);
  assert.match(HEYCATCH_TAG, /site: "landing"/);
  assert.match(HEYCATCH_TAG, /requestBatching: false/);
  assert.match(HEYCATCH_TAG, /framework: "web"/);
  assert.match(HEYCATCH_TAG, /agent: "cursor"/);
  assert.equal(HEYCATCH_TAG.includes("frameworkVersion"), false);
  assert.equal(HEYCATCH_TAG.includes("apiHost"), false);
  assert.equal(HEYCATCH_TAG.includes("typeof window"), false);
  assert.equal(HEYCATCH_TAG.includes("import("), false);
});

test("heycatch tag is once, directly after the google tag, on every html page", () => {
  const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const html of [
    home,
    injectBlogLinks(home),
    renderBlogIndex([summary()]),
    renderBlogIndex([]),
    renderBlogIndex(null),
    renderBlogPost(article()),
    renderNotFound(true),
    renderNotFound(false),
    renderUnavailable(true),
    renderUnavailable(false),
  ]) {
    assert.equal(html.split(HEYCATCH_TAG).length, 2);
    assert.equal(html.includes(`${GOOGLE_TAG}\n${HEYCATCH_TAG}`), true);
  }
  const xml = renderSitemap([summary()]);
  assert.equal(xml.includes(HEYCATCH_TAG), false);
  assert.equal(xml.includes("esm.sh"), false);
  assert.equal(xml.includes("hck_pk_"), false);
});

test("sitemap lists the blog and every post", () => {
  const xml = renderSitemap([summary(), summary({ slug: "second", updated: "2026-12-01" })]);
  assert.match(xml, /<loc>https:\/\/www\.practiceos\.info\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.practiceos\.info\/blog<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.practiceos\.info\/blog\/plan-a-practice<\/loc><lastmod>2026-10-15<\/lastmod>/);
  assert.match(xml, /<loc>https:\/\/www\.practiceos\.info\/blog\/second<\/loc><lastmod>2026-12-01<\/lastmod>/);
});

test("dates format in UTC", () => {
  assert.equal(formatDate("2026-10-14"), "October 14, 2026");
  assert.equal(formatMeta("2026-10-14", 6), "October 14, 2026 · 6 min read");
  assert.equal(formatMeta("2026-10-14", 0), "October 14, 2026");
});

test("homepage markers become blog links only when injected", () => {
  const home = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.match(home, /<!-- blog-nav -->/);
  assert.match(home, /<!-- blog-footer -->/);
  assert.match(home, /href="\/site\.css"/);
  assert.match(home, /https:\/\/practiceos\.pro\/signup/);
  assert.match(home, /https:\/\/practiceos\.pro\/login/);
  assert.match(home, /https:\/\/practiceos\.pro\/pricing/);
  const withBlog = injectBlogLinks(home);
  assert.match(withBlog, /<a href="\/blog">Blog<\/a>/);
  assert.equal(withBlog.includes("<!-- blog-nav -->"), false);
});

test("robots.txt names the production sitemap", () => {
  const robots = readFileSync(new URL("../public/robots.txt", import.meta.url), "utf8");
  assert.match(robots, /Sitemap: https:\/\/www\.practiceos\.info\/sitemap\.xml/);
});

test("the fixed header rule does not pin the article table of contents", () => {
  const css = readFileSync(new URL("../public/site.css", import.meta.url), "utf8");
  assert.match(css, /body > nav \{/);
  assert.equal(/^\s*nav \{/m.test(css), false);
});

test("routes", () => {
  assert.deepEqual(matchRoute("/blog"), { type: "blog" });
  assert.deepEqual(matchRoute("/blog/"), { type: "blog" });
  assert.deepEqual(matchRoute("/blog/plan-a-practice"), { type: "post", slug: "plan-a-practice" });
  assert.deepEqual(matchRoute("/blog/a%2Fb"), { type: "not-found" });
  assert.deepEqual(matchRoute("/sitemap.xml"), { type: "sitemap" });
  assert.deepEqual(matchRoute("/"), { type: "home" });
  assert.deepEqual(matchRoute("/site.css"), { type: "asset" });
});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

test("list fetch pages until total and sends the key only as a query param", async () => {
  const seen: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = new URL(input);
    seen.push(`${url.pathname}?${url.searchParams.get("offset") ?? ""}`);
    assert.equal(url.searchParams.get("key"), KEY);
    assert.equal(init?.headers && (init.headers as Record<string, string>).Authorization, undefined);
    const offset = Number(url.searchParams.get("offset") ?? "0");
    if (url.pathname.endsWith("/articles") && offset === 0) {
      return jsonResponse({
        articles: [summary(), summary({ slug: "second", title: "Second" })],
        total: 3,
        limit: 50,
        offset: 0,
      });
    }
    return jsonResponse({
      articles: [summary({ slug: "third", title: "Third", updated: "2026-12-02" })],
      total: 3,
      limit: 50,
      offset: 50,
    });
  };

  const articles = await fetchAllArticles(KEY, fetchImpl);
  assert.equal(articles?.length, 3);
  assert.deepEqual(seen, ["/v1/articles?0", "/v1/articles?2"]);
  assert.equal(articles?.some((item) => JSON.stringify(item).includes(KEY)), false);
});

test("missing key does not call the network", async () => {
  let called = false;
  const fetchImpl: FetchLike = async () => {
    called = true;
    return jsonResponse({});
  };
  assert.equal(await fetchAllArticles(undefined, fetchImpl), null);
  assert.equal(called, false);
});

test("429 is retried once", async () => {
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    if (calls === 1) return jsonResponse({ error: "slow" }, 429, { "Retry-After": "0" });
    return jsonResponse({ article: article() });
  };
  const result = await fetchArticle("plan-a-practice", KEY, fetchImpl);
  assert.equal(calls, 2);
  assert.equal(result.ok, true);
});

test("redirects are not followed", async () => {
  const fetchImpl: FetchLike = async () => new Response(null, { status: 302, headers: { location: "https://evil.test/?key=stolen" } });
  assert.equal(await fetchAllArticles(KEY, fetchImpl), null);
});

test("article 404 is distinct from an outage", async () => {
  const missing: FetchLike = async () => jsonResponse({ error: "missing" }, 404);
  const down: FetchLike = async () => {
    throw new Error("timeout");
  };
  const notFound = await fetchArticle("nope", KEY, missing);
  const outage = await fetchArticle("nope", KEY, down);
  assert.deepEqual(notFound, { ok: false, status: 404 });
  assert.deepEqual(outage, { ok: false, status: 0 });
});

test("an outage is not retried on every page view", async () => {
  let now = 1_000;
  let calls = 0;
  const cache = memoryCache(() => now);
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    throw new Error("down");
  };
  assert.equal(await loadArticleList(KEY, cache, fetchImpl), null);
  assert.equal(await loadArticleList(KEY, cache, fetchImpl), null);
  assert.equal(calls, 1);
  now += FRESH_MS;
  assert.equal(await loadArticleList(KEY, cache, fetchImpl), null);
  assert.equal(calls, 2);
});

test("cache serves a fresh list and falls back to the last good list", async () => {
  let now = 1_000;
  const cache = memoryCache(() => now);
  let mode: "ok" | "down" = "ok";
  const fetchImpl: FetchLike = async () => {
    if (mode === "down") throw new Error("down");
    return jsonResponse({ articles: [summary()], total: 1, limit: 50, offset: 0 });
  };

  const first = await loadArticleList(KEY, cache, fetchImpl);
  assert.equal(first?.length, 1);
  mode = "down";
  now += FRESH_MS;
  const stale = await loadArticleList(KEY, cache, fetchImpl);
  assert.equal(stale?.length, 1);
  now += STALE_MS;
  const gone = await loadArticleList(KEY, cache, fetchImpl);
  assert.equal(gone, null);
});

test("a published article is cached and a 404 does not revive it", async () => {
  const cache = memoryCache();
  let status = 200;
  const fetchImpl: FetchLike = async () => (status === 200 ? jsonResponse({ article: article() }) : jsonResponse({}, 404));
  const ok = await loadArticle("plan-a-practice", KEY, cache, fetchImpl);
  assert.equal(ok.kind, "ok");
  status = 404;
  const freshStill = await loadArticle("plan-a-practice", KEY, cache, fetchImpl);
  assert.equal(freshStill.kind, "ok");

  let now = 1_000;
  const expired = memoryCache(() => now);
  await expired.set("articles:slug:plan-a-practice", JSON.stringify(article()));
  now += FRESH_MS + 5;
  const removed = await loadArticle("plan-a-practice", KEY, expired, fetchImpl);
  assert.equal(removed.kind, "not-found");
});

test("an empty article list is fetched again and never stored", async () => {
  let now = 1_000;
  let calls = 0;
  const cache = memoryCache(() => now);
  const fetchImpl: FetchLike = async (input) => {
    calls += 1;
    const url = new URL(input);
    assert.equal(url.origin, "https://api.heycatch.ai");
    assert.equal(url.pathname, "/v1/articles");
    assert.equal(url.searchParams.get("key"), KEY);
    if (calls < 3) return jsonResponse({ articles: [], total: 0, limit: 50, offset: 0 });
    return jsonResponse({ articles: [summary()], total: 1, limit: 50, offset: 0 });
  };

  assert.deepEqual(await loadArticleList(KEY, cache, fetchImpl), []);
  now += FRESH_MS - 1;
  assert.deepEqual(await loadArticleList(KEY, cache, fetchImpl), []);
  assert.equal(calls, 2);
  assert.equal(await cache.get("articles:list"), null);

  const published = await loadArticleList(KEY, cache, fetchImpl);
  assert.equal(published?.length, 1);
  assert.equal(calls, 3);
  now += 1_000;
  assert.equal((await loadArticleList(KEY, cache, fetchImpl))?.length, 1);
  assert.equal(calls, 3);
});

test("a cached empty list is not served", async () => {
  let sets = 0;
  const cache: JsonCache = {
    async get(key) {
      return key === "articles:list" ? "[]" : null;
    },
    async getStale(key) {
      return key === "articles:list" ? "[]" : null;
    },
    async set() {
      sets += 1;
    },
  };
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    return jsonResponse({ articles: [], total: 0, limit: 50, offset: 0 });
  };
  assert.deepEqual(await loadArticleList(KEY, cache, fetchImpl), []);
  assert.equal(calls, 1);
  assert.equal(sets, 0);
});

test("memory cache does not store an empty list", async () => {
  const cache = memoryCache();
  await cache.set("articles:list", "[]");
  await cache.set("articles:list", "[\n]");
  assert.equal(await cache.get("articles:list"), null);
  assert.equal(await cache.getStale("articles:list"), null);
  await cache.set("articles:list", JSON.stringify([summary()]));
  assert.match((await cache.get("articles:list")) ?? "", /plan-a-practice/);
  await cache.set("articles:list", "[]");
  assert.match((await cache.get("articles:list")) ?? "", /plan-a-practice/);
});

test("a post 404 is not cached", async () => {
  const cache = memoryCache();
  const sets: string[] = [];
  const recording: JsonCache = {
    get: (key) => cache.get(key),
    getStale: (key) => cache.getStale(key),
    set: async (key, value) => {
      sets.push(key);
      await cache.set(key, value);
    },
  };
  let calls = 0;
  const fetchImpl: FetchLike = async () => {
    calls += 1;
    if (calls < 3) return jsonResponse({ error: "missing" }, 404);
    return jsonResponse({ article: article() });
  };
  assert.equal((await loadArticle("plan-a-practice", KEY, recording, fetchImpl)).kind, "not-found");
  assert.equal((await loadArticle("plan-a-practice", KEY, recording, fetchImpl)).kind, "not-found");
  assert.equal(calls, 2);
  assert.deepEqual(sets, []);
  assert.equal((await loadArticle("plan-a-practice", KEY, recording, fetchImpl)).kind, "ok");
  assert.equal(calls, 3);
  assert.deepEqual(sets, ["articles:slug:plan-a-practice"]);
});

async function withFetch<T>(fetchImpl: FetchLike, run: () => Promise<T>): Promise<T> {
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    return fetchImpl(url, init);
  }) as typeof fetch;
  try {
    return await run();
  } finally {
    globalThis.fetch = previous;
  }
}

test.describe("blog handler", { concurrency: 1 }, () => {
  test("/blog/ serves the index and does not cache the empty state", async () => {
    const env = {} as Env;
    const response = await handler.fetch(new Request("https://www.practiceos.info/blog/"), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.text();
    assert.match(body, /No articles yet/);
    assert.match(body, /<link rel="canonical" href="https:\/\/www\.practiceos\.info\/blog"/);

    const pro = await handler.fetch(new Request("https://www.practiceos.pro/blog/"), env);
    assert.equal(pro.status, 200);
    assert.equal(pro.headers.get("cache-control"), "no-store");
    assert.match(await pro.text(), /<link rel="canonical" href="https:\/\/practiceos\.pro\/blog"/);

    const head = await handler.fetch(new Request("https://practiceos.pro/blog/", { method: "HEAD" }), env);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
    assert.equal(head.headers.get("cache-control"), "no-store");
    assert.match(head.headers.get("content-type") ?? "", /text\/html/);
  });

  test("sitemap on the pro host uses that origin", async () => {
    const response = await handler.fetch(new Request("https://practiceos.pro/sitemap.xml"), {} as Env);
    assert.equal(response.status, 200);
    const xml = await response.text();
    assert.match(xml, /<loc>https:\/\/practiceos\.pro\/<\/loc>/);
    assert.match(xml, /<loc>https:\/\/practiceos\.pro\/blog<\/loc>/);
    assert.equal(xml.includes("practiceos.info"), false);
  });

  test("a forwarded pro host rewrites blog urls and keeps the article cache", async () => {
    await withFetch(async (input) => {
      const url = new URL(input);
      assert.equal(url.origin, "https://api.heycatch.ai");
      assert.equal(url.searchParams.get("key"), KEY);
      if (url.pathname === "/v1/articles") {
        return jsonResponse({ articles: [summary()], total: 1, limit: 50, offset: 0 });
      }
      if (url.pathname === "/v1/articles/plan-a-practice") return jsonResponse({ article: article() });
      return jsonResponse({ error: "missing" }, 404);
    }, async () => {
      const headers = { "x-forwarded-host": "practiceos.pro", host: "www.practiceos.info" };
      const env = { HEYCATCH_API_KEY: KEY } as Env;

      const index = await handler.fetch(new Request("https://www.practiceos.info/blog/", { headers }), env);
      assert.equal(index.status, 200);
      assert.equal(index.headers.get("cache-control"), "public, max-age=120");
      const indexHtml = await index.text();
      assert.match(indexHtml, /How to plan a practice/);
      assert.match(indexHtml, /<link rel="canonical" href="https:\/\/practiceos\.pro\/blog"/);
      assert.match(indexHtml, /<meta property="og:url" content="https:\/\/practiceos\.pro\/blog"/);

      const sitemap = await handler.fetch(new Request("https://www.practiceos.info/sitemap.xml", { headers }), env);
      const xml = await sitemap.text();
      assert.match(xml, /<loc>https:\/\/practiceos\.pro\/blog\/plan-a-practice<\/loc><lastmod>2026-10-15<\/lastmod>/);
      assert.equal(xml.includes("practiceos.info"), false);

      const post = await handler.fetch(new Request("https://www.practiceos.info/blog/plan-a-practice", { headers }), env);
      assert.equal(post.status, 200);
      assert.equal(post.headers.get("cache-control"), "public, max-age=120");
      const postHtml = await post.text();
      assert.match(postHtml, /<link rel="canonical" href="https:\/\/practiceos\.pro\/blog\/plan-a-practice"/);
      assert.match(postHtml, /<meta property="og:url" content="https:\/\/practiceos\.pro\/blog\/plan-a-practice"/);
      const script = postHtml.match(/<script type="application\/ld\+json">[\s\S]*?<\/script>/)?.[0] ?? "";
      assert.equal(readJsonLd(script).url, `${PRO_ORIGIN}/blog/plan-a-practice`);
      assert.equal(readJsonLd(script).mainEntityOfPage, `${PRO_ORIGIN}/blog/plan-a-practice`);

      const missing = await handler.fetch(new Request("https://www.practiceos.info/blog/not-published", { headers }), env);
      assert.equal(missing.status, 404);
      assert.equal(missing.headers.get("cache-control"), "no-store");
      const again = await handler.fetch(new Request("https://www.practiceos.info/blog/not-published", { headers }), env);
      assert.equal(again.status, 404);
      assert.equal(again.headers.get("cache-control"), "no-store");
    });
  });

  test("a forwarded host outside the allow list cannot set the sitemap origin", async () => {
    await withFetch(async () => jsonResponse({ articles: [summary()], total: 1, limit: 50, offset: 0 }), async () => {
      const response = await handler.fetch(
        new Request("https://www.practiceos.info/sitemap.xml", {
          headers: { "x-forwarded-host": "evil.example", host: "www.practiceos.info" },
        }),
        { HEYCATCH_API_KEY: KEY } as Env,
      );
      const xml = await response.text();
      assert.match(xml, /<loc>https:\/\/www\.practiceos\.info\/blog\/plan-a-practice<\/loc>/);
      assert.equal(xml.includes("evil.example"), false);
    });
  });
});
