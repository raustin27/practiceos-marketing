/** Fresh window is inside HeyCatch's 60–300s revalidation range. */
export const FRESH_MS = 120_000;
/** Keep the last good payload so an API blip does not blank the blog. */
export const STALE_MS = 24 * 60 * 60 * 1000;

export interface JsonCache {
  get(key: string): Promise<string | null>;
  getStale(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

type Entry = { value: string; storedAt: number };

/** JSON.stringify([]) — an empty article list must not be stored or replayed. */
function isEmptyList(value: string): boolean {
  return value.replace(/\s/g, "") === "[]";
}

export function memoryCache(now: () => number = Date.now): JsonCache {
  const store = new Map<string, Entry>();
  return {
    async get(key) {
      const entry = store.get(key);
      if (!entry || isEmptyList(entry.value)) return null;
      if (now() - entry.storedAt >= FRESH_MS) return null;
      return entry.value;
    },
    async getStale(key) {
      const entry = store.get(key);
      if (!entry || isEmptyList(entry.value)) return null;
      if (now() - entry.storedAt >= STALE_MS) return null;
      return entry.value;
    },
    async set(key, value) {
      if (isEmptyList(value)) return;
      store.set(key, { value, storedAt: now() });
    },
  };
}

function cacheRequest(key: string): Request {
  return new Request(`https://heycatch-cache.internal/${encodeURIComponent(key)}`);
}

/** Edge cache. Keys are internal names and never include the API key. */
export function workerCache(): JsonCache {
  async function read(key: string): Promise<Entry | null> {
    const hit = await caches.default.match(cacheRequest(key));
    if (!hit) return null;
    const entry = (await hit.json()) as Entry;
    if (typeof entry?.value !== "string" || typeof entry.storedAt !== "number") return null;
    return entry;
  }

  return {
    async get(key) {
      const entry = await read(key);
      if (!entry || isEmptyList(entry.value)) return null;
      if (Date.now() - entry.storedAt >= FRESH_MS) return null;
      return entry.value;
    },
    async getStale(key) {
      const entry = await read(key);
      if (!entry || isEmptyList(entry.value)) return null;
      if (Date.now() - entry.storedAt >= STALE_MS) return null;
      return entry.value;
    },
    async set(key, value) {
      if (isEmptyList(value)) return;
      const body = JSON.stringify({ storedAt: Date.now(), value } satisfies Entry);
      await caches.default.put(
        cacheRequest(key),
        new Response(body, {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": `public, max-age=${Math.floor(STALE_MS / 1000)}`,
          },
        }),
      );
    },
  };
}

export function resilientCache(inner: JsonCache): JsonCache {
  return {
    async get(key) {
      try {
        return await inner.get(key);
      } catch {
        return null;
      }
    },
    async getStale(key) {
      try {
        return await inner.getStale(key);
      } catch {
        return null;
      }
    },
    async set(key, value) {
      try {
        await inner.set(key, value);
      } catch {
        // Serving the page matters more than storing the cache entry.
      }
    },
  };
}
