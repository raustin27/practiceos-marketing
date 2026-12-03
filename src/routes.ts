export type Route =
  | { type: "home" }
  | { type: "blog" }
  | { type: "post"; slug: string }
  | { type: "sitemap" }
  | { type: "not-found" }
  | { type: "asset" };

export function matchRoute(pathname: string): Route {
  let path = pathname;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  if (path === "/" || path === "/index.html") return { type: "home" };
  if (path === "/blog") return { type: "blog" };
  if (path === "/sitemap.xml") return { type: "sitemap" };
  if (!path.startsWith("/blog/")) return { type: "asset" };

  const raw = path.slice("/blog/".length);
  if (!raw || raw.includes("/")) return { type: "not-found" };

  let slug: string;
  try {
    slug = decodeURIComponent(raw);
  } catch {
    return { type: "not-found" };
  }
  if (!slug || slug === "." || slug === ".." || slug.includes("/") || slug.includes("\\") || slug.includes("\0")) {
    return { type: "not-found" };
  }
  return { type: "post", slug };
}
