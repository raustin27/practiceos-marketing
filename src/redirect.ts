import { SITE_ORIGIN } from "./layout.ts";

const PRODUCTION_HOSTS = new Set(["practiceos.info", "www.practiceos.info"]);

function headerScheme(request: Request): "http" | "https" | null {
  // Cloudflare overwrites this with the scheme the client actually used.
  const forwarded = request.headers.get("X-Forwarded-Proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded === "http" || forwarded === "https") return forwarded;

  const visitor = request.headers.get("CF-Visitor");
  if (visitor) {
    try {
      const parsed = JSON.parse(visitor) as { scheme?: unknown };
      if (parsed.scheme === "http" || parsed.scheme === "https") return parsed.scheme;
    } catch {
      // Ignore a malformed edge header and fall through.
    }
  }
  return null;
}

/**
 * Plain HTTP on the public hosts should land on https://www.practiceos.info.
 * Local wrangler (127.0.0.1, localhost, *.workers.dev) is left alone.
 * Returns the absolute Location, or null when the request should be served.
 */
export function canonicalHttpsRedirect(request: Request): string | null {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }

  const hostHeader = request.headers.get("Host") ?? url.host;
  const hostname = hostHeader.replace(/:\d+$/, "").replace(/\.$/, "").toLowerCase();
  if (!PRODUCTION_HOSTS.has(hostname)) return null;

  const scheme = headerScheme(request) ?? (url.protocol === "https:" ? "https" : "http");
  if (scheme !== "http") return null;

  const path = url.pathname || "/";
  return new URL(`${path}${url.search}`, `${SITE_ORIGIN}/`).toString();
}

export function redirectResponse(location: string): Response {
  return new Response(`Redirecting to ${location}\n`, {
    status: 301,
    headers: {
      location,
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

/** HeyCatch reserves /a–/z and /0–/9. The campaign query is the attribution. */
const HEYCATCH_SHORT_LINK = /^\/[a-z0-9]$/;

export function heycatchShortLinkLocation(pathname: string): string | null {
  if (!HEYCATCH_SHORT_LINK.test(pathname)) return null;
  return `/?utm_source=heycatch&utm_campaign=${pathname.slice(1)}`;
}

export function temporaryRedirect(location: string): Response {
  return new Response(null, {
    status: 302,
    headers: {
      location,
      "cache-control": "public, max-age=3600",
    },
  });
}
