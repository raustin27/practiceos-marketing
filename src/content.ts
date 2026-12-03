import type { JsonCache } from "./cache.ts";
import { fetchAllArticles, fetchArticle, type FetchLike } from "./heycatch.ts";
import type { Article, ArticleSummary } from "./types.ts";

const LIST_KEY = "articles:list";
const LIST_ERROR_KEY = "articles:list:error";

function articleKey(slug: string): string {
  return `articles:slug:${slug}`;
}

export async function loadArticleList(
  apiKey: string | undefined,
  cache: JsonCache,
  fetchImpl?: FetchLike,
): Promise<ArticleSummary[] | null> {
  const fresh = await cache.get(LIST_KEY);
  if (fresh != null) {
    try {
      const parsed = JSON.parse(fresh) as ArticleSummary[];
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // Fall through and refetch.
    }
  }

  const readStale = async (): Promise<ArticleSummary[] | null> => {
    const stale = await cache.getStale(LIST_KEY);
    if (stale == null) return null;
    try {
      const parsed = JSON.parse(stale) as ArticleSummary[];
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  if (await cache.get(LIST_ERROR_KEY)) return readStale();

  const loaded = await fetchAllArticles(apiKey, fetchImpl);
  if (loaded) {
    await cache.set(LIST_KEY, JSON.stringify(loaded));
    return loaded;
  }

  await cache.set(LIST_ERROR_KEY, "1");
  return readStale();
}

export type LoadedArticle =
  | { kind: "ok"; article: Article }
  | { kind: "not-found" }
  | { kind: "unavailable" };

export async function loadArticle(
  slug: string,
  apiKey: string | undefined,
  cache: JsonCache,
  fetchImpl?: FetchLike,
): Promise<LoadedArticle> {
  const key = articleKey(slug);
  const fresh = await cache.get(key);
  if (fresh != null) {
    try {
      return { kind: "ok", article: JSON.parse(fresh) as Article };
    } catch {
      // Refetch.
    }
  }

  const result = await fetchArticle(slug, apiKey, fetchImpl);
  if (result.ok) {
    await cache.set(key, JSON.stringify(result.article));
    return { kind: "ok", article: result.article };
  }
  if (result.status === 404) return { kind: "not-found" };

  const stale = await cache.getStale(key);
  if (stale != null) {
    try {
      return { kind: "ok", article: JSON.parse(stale) as Article };
    } catch {
      return { kind: "unavailable" };
    }
  }
  return { kind: "unavailable" };
}
