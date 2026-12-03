import { POST_CTA, SITE_ORIGIN, absoluteUrl, isOwnedHost, postPath, renderPage } from "./layout.ts";
import { escapeHtml, prepareContent } from "./sanitize.ts";
import type { Article, ArticleSummary } from "./types.ts";

const RTL = new Set(["ar", "he", "fa", "ur"]);

export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return iso;
  const date = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatMeta(published: string, readTime: number): string {
  const date = formatDate(published);
  if (readTime > 0) return `${date} · ${readTime} min read`;
  return date;
}

function safeImageUrl(value: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function articleImage(article: ArticleSummary): string | null {
  return safeImageUrl(article.hero_image_url) ?? safeImageUrl(article.featured_image);
}

function articleAttrs(language: string): string {
  const primary = language.trim().toLowerCase().split("-")[0] ?? "";
  const attrs = ['class="blog-article"'];
  if (/^[a-z]{2,3}$/.test(primary) && primary !== "en") attrs.push(`lang="${primary}"`);
  if (RTL.has(primary)) attrs.push('dir="rtl"');
  return attrs.join(" ");
}

function ownedUrl(value: unknown): boolean {
  if (typeof value !== "string" || !value) return false;
  try {
    return isOwnedHost(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function jsonLdScript(jsonLd: Record<string, unknown> | null, canonical: string): string {
  if (!jsonLd || Object.keys(jsonLd).length === 0) return "";
  const data: Record<string, unknown> = { ...jsonLd };
  const urlMissing = typeof data.url !== "string" || data.url.length === 0;
  if (urlMissing || ownedUrl(data.url)) data.url = canonical;
  if (urlMissing || ownedUrl(data.mainEntityOfPage)) data.mainEntityOfPage = canonical;
  const serialized = JSON.stringify(data).replace(/</g, "\\u003c");
  return `<script type="application/ld+json">${serialized}</script>`;
}

export function renderBlogIndex(articles: ArticleSummary[] | null, origin: string = SITE_ORIGIN): string {
  const showBlogLink = Boolean(articles && articles.length > 0);
  let main: string;
  if (!articles || articles.length === 0) {
    main = `<p class="blog-empty">No articles yet.</p>`;
  } else {
    const items = articles
      .map((article) => {
        const meta = formatMeta(article.published, article.read_time);
        return `<li class="blog-item"><a href="${escapeHtml(postPath(article.slug))}">${escapeHtml(article.title)}</a><p class="blog-meta">${escapeHtml(meta)}</p></li>`;
      })
      .join("");
    main = `<ul class="blog-list">${items}</ul>`;
  }

  return renderPage({
    title: "Blog — PracticeOS",
    description: "Coaching notes from PracticeOS for youth baseball and softball coaches.",
    canonicalPath: "/blog",
    ogType: "website",
    showBlogLink,
    blogCurrent: true,
    origin,
    body: `<main class="blog-page">
    <div class="blog-wrap">
      <h1 class="section-title">Blog</h1>
      ${main}
    </div>
  </main>`,
  });
}

export function renderBlogPost(article: Article, origin: string = SITE_ORIGIN): string {
  const canonical = absoluteUrl(postPath(article.slug), origin);
  const image = articleImage(article);
  const imageHtml = image ? `<img class="blog-hero" src="${escapeHtml(image)}" alt="" />` : "";
  const content = prepareContent(article.content_html);
  const body = `<main class="blog-page">
    <div class="blog-wrap">
      <article ${articleAttrs(article.language)}>
        <h1 class="section-title">${escapeHtml(article.title)}</h1>
        <p class="blog-meta">${escapeHtml(formatMeta(article.published, article.read_time))}</p>
        ${imageHtml}
        <div class="article-body">${content}</div>
      </article>
    </div>
  </main>
  ${POST_CTA}`;

  return renderPage({
    title: article.title,
    description: article.meta_description,
    canonicalPath: postPath(article.slug),
    ogType: "article",
    showBlogLink: true,
    origin,
    body,
    extraHead: jsonLdScript(article.jsonLd, canonical),
    ogImage: image ?? undefined,
  });
}

export function renderNotFound(showBlogLink = false): string {
  return renderPage({
    title: "Page not found — PracticeOS",
    description: "That page is not on PracticeOS.",
    canonicalPath: "",
    ogType: "website",
    showBlogLink,
    robots: "noindex",
    body: `<main class="blog-page">
    <div class="blog-wrap not-found">
      <h1 class="section-title">Page not found</h1>
      <p>That article isn't available. Head back to the blog or the PracticeOS home page.</p>
      <a href="/blog" class="btn-secondary">Back to the blog</a>
    </div>
  </main>`,
  });
}

export function renderUnavailable(showBlogLink = false): string {
  return renderPage({
    title: "Blog — PracticeOS",
    description: "Coaching notes from PracticeOS for youth baseball and softball coaches.",
    canonicalPath: "",
    ogType: "website",
    showBlogLink,
    robots: "noindex",
    body: `<main class="blog-page">
    <div class="blog-wrap">
      <h1 class="section-title">Blog</h1>
      <p class="blog-empty">This article is temporarily unavailable.</p>
      <p class="blog-meta"><a href="/blog">Back to the blog</a></p>
    </div>
  </main>`,
  });
}

export function renderSitemap(articles: ArticleSummary[], origin: string = SITE_ORIGIN): string {
  const urls = [
    { loc: absoluteUrl("/", origin), lastmod: "" },
    { loc: absoluteUrl("/blog", origin), lastmod: "" },
    ...articles.map((article) => ({
      loc: absoluteUrl(postPath(article.slug), origin),
      lastmod: lastmod(article.updated),
    })),
  ];
  const body = urls
    .map((url) => {
      const last = url.lastmod ? `<lastmod>${escapeHtml(url.lastmod)}</lastmod>` : "";
      return `<url><loc>${escapeHtml(url.loc)}</loc>${last}</url>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${body}</urlset>\n`;
}

function lastmod(updated: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(updated);
  if (!match) return "";
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${match[1]}-${match[2]}-${match[3]}`;
}
