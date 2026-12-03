import type { Article, ArticleSummary } from "./types.ts";

const API_BASE = "https://api.heycatch.ai/v1";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

type Upstream = { status: number; body: string };

function retryDelayMs(header: string | null): number {
  if (!header) return 1000;
  const seconds = Number(header);
  if (!Number.isFinite(seconds)) return 1000;
  if (seconds <= 0) return 0;
  return Math.min(seconds, 10) * 1000;
}

async function requestHeyCatch(path: string, apiKey: string, fetchImpl: FetchLike): Promise<Upstream | null> {
  const url = new URL(`${API_BASE}${path}`);
  url.searchParams.set("key", apiKey);

  const attempt = async (): Promise<Response> =>
    fetchImpl(url.toString(), {
      method: "GET",
      redirect: "manual",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });

  try {
    let response = await attempt();
    if (response.status === 429) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs(response.headers.get("Retry-After"))));
      response = await attempt();
    }
    if (response.status >= 300 && response.status < 400) return null;
    return { status: response.status, body: await response.text() };
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function stringField(record: Record<string, unknown>, key: string): string {
  return typeof record[key] === "string" ? (record[key] as string) : "";
}

export function normalizeSummary(value: unknown): ArticleSummary | null {
  const record = asRecord(value);
  if (!record || typeof record.slug !== "string" || !record.slug || typeof record.title !== "string") return null;
  const keywords = Array.isArray(record.keywords) ? record.keywords.filter((item): item is string => typeof item === "string") : [];
  return {
    id: stringField(record, "id"),
    slug: record.slug,
    title: record.title,
    meta_description: stringField(record, "meta_description"),
    published: stringField(record, "published"),
    updated: stringField(record, "updated"),
    read_time: typeof record.read_time === "number" ? record.read_time : 0,
    language: stringField(record, "language"),
    featured_image: stringField(record, "featured_image"),
    hero_image_url: stringField(record, "hero_image_url"),
    keywords,
  };
}

function normalizeArticle(value: unknown): Article | null {
  const summary = normalizeSummary(value);
  const record = asRecord(value);
  if (!summary || !record) return null;
  return {
    ...summary,
    content_html: stringField(record, "content_html"),
    jsonLd: asRecord(record.jsonLd),
  };
}

export async function fetchAllArticles(apiKey: string | undefined, fetchImpl: FetchLike = fetch): Promise<ArticleSummary[] | null> {
  if (!apiKey) return null;
  const first = await requestHeyCatch("/articles?limit=50&offset=0", apiKey, fetchImpl);
  if (!first || first.status !== 200) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(first.body);
  } catch {
    return null;
  }
  const root = asRecord(payload);
  if (!root || !Array.isArray(root.articles)) return null;

  const articles: ArticleSummary[] = [];
  const seen = new Set<string>();
  const add = (items: unknown[]) => {
    for (const item of items) {
      const summary = normalizeSummary(item);
      if (!summary || seen.has(summary.slug)) continue;
      seen.add(summary.slug);
      articles.push(summary);
    }
  };

  add(root.articles);
  const total = typeof root.total === "number" ? root.total : articles.length;
  let offset = root.articles.length;

  while (articles.length < total) {
    if (offset > total + 50 || offset > 5000) return null;
    const page = await requestHeyCatch(`/articles?limit=50&offset=${offset}`, apiKey, fetchImpl);
    if (!page || page.status !== 200) return null;
    let pagePayload: unknown;
    try {
      pagePayload = JSON.parse(page.body);
    } catch {
      return null;
    }
    const pageRoot = asRecord(pagePayload);
    if (!pageRoot || !Array.isArray(pageRoot.articles) || pageRoot.articles.length === 0) return null;
    const before = articles.length;
    add(pageRoot.articles);
    offset += pageRoot.articles.length;
    if (articles.length === before) return null;
  }

  return articles;
}

export type ArticleResult =
  | { ok: true; article: Article }
  | { ok: false; status: number };

export async function fetchArticle(slug: string, apiKey: string | undefined, fetchImpl: FetchLike = fetch): Promise<ArticleResult> {
  if (!apiKey) return { ok: false, status: 0 };
  const response = await requestHeyCatch(`/articles/${encodeURIComponent(slug)}`, apiKey, fetchImpl);
  if (!response) return { ok: false, status: 0 };
  if (response.status === 404) return { ok: false, status: 404 };
  if (response.status !== 200) return { ok: false, status: response.status };
  try {
    const payload = asRecord(JSON.parse(response.body));
    const article = payload ? normalizeArticle(payload.article) : null;
    if (!article) return { ok: false, status: 0 };
    return { ok: true, article };
  } catch {
    return { ok: false, status: 0 };
  }
}
