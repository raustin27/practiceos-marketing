import { escapeHtml } from "./sanitize.ts";

export const SITE_ORIGIN = "https://www.practiceos.info";
export const PRO_ORIGIN = "https://practiceos.pro";

const PRO_HOSTS = new Set(["practiceos.pro", "www.practiceos.pro"]);
const INFO_HOSTS = new Set(["practiceos.info", "www.practiceos.info"]);
const PUBLIC_ORIGINS = new Set<string>([SITE_ORIGIN, PRO_ORIGIN]);

/** First value of a Host or X-Forwarded-Host header, without port or a trailing dot. */
function normalizeHost(value: string | null): string {
  if (!value) return "";
  const first = value.split(",")[0]?.trim().toLowerCase() ?? "";
  const bare = first.endsWith(".") ? first.slice(0, -1) : first;
  const colon = bare.lastIndexOf(":");
  if (colon > -1 && /^\d+$/.test(bare.slice(colon + 1))) return bare.slice(0, colon);
  return bare;
}

export function isOwnedHost(host: string): boolean {
  const normalized = normalizeHost(host);
  return PRO_HOSTS.has(normalized) || INFO_HOSTS.has(normalized);
}

/**
 * Public origin for canonical, Open Graph, JSON-LD, and sitemap URLs.
 * practiceos.pro and www.practiceos.pro map to https://practiceos.pro.
 * X-Forwarded-Host wins only when it is one of those hosts (Vercel rewrites).
 * Any other host, including a spoofed forwarded host, stays on www.practiceos.info.
 */
export function publicOrigin(request: Request): string {
  if (PRO_HOSTS.has(normalizeHost(request.headers.get("x-forwarded-host")))) return PRO_ORIGIN;
  const hostHeader = request.headers.get("host");
  if (PRO_HOSTS.has(normalizeHost(hostHeader))) return PRO_ORIGIN;
  if (!hostHeader) {
    try {
      if (PRO_HOSTS.has(normalizeHost(new URL(request.url).host))) return PRO_ORIGIN;
    } catch {
      // A malformed request URL still has a safe default origin.
    }
  }
  return SITE_ORIGIN;
}

const NAV_LOGO = `<svg width="28" height="28" viewBox="0 0 100 100" fill="none" aria-hidden="true">
          <circle cx="50" cy="50" r="40" stroke="#0D6EFD" stroke-width="8" stroke-linecap="round" stroke-dasharray="48.8 14" transform="rotate(-35 50 50)"/>
          <circle cx="78.3" cy="78.3" r="3.5" fill="#0D6EFD"/>
          <circle cx="21.7" cy="78.3" r="3.5" fill="#0D6EFD"/>
          <circle cx="21.7" cy="21.7" r="3.5" fill="#0D6EFD"/>
          <circle cx="78.3" cy="21.7" r="5.5" fill="#0D6EFD"/>
          <polygon points="50,22 78,50 50,78 22,50" stroke="white" stroke-width="2.5" stroke-linejoin="round"/>
          <circle cx="50" cy="22" r="3.5" fill="white"/>
          <circle cx="78" cy="50" r="3.5" fill="white"/>
          <circle cx="50" cy="78" r="3.5" fill="white"/>
          <circle cx="22" cy="50" r="3.5" fill="white"/>
          <circle cx="50" cy="50" r="2.5" fill="white"/>
        </svg>`;

const FOOTER_LOGO = `<svg width="24" height="24" viewBox="0 0 100 100" fill="none" aria-hidden="true">
          <circle cx="50" cy="50" r="40" stroke="#0D6EFD" stroke-width="8" stroke-linecap="round" stroke-dasharray="48.8 14" transform="rotate(-35 50 50)"/>
          <circle cx="78.3" cy="21.7" r="5.5" fill="#0D6EFD"/>
          <polygon points="50,22 78,50 50,78 22,50" stroke="white" stroke-width="2.5" stroke-linejoin="round"/>
          <circle cx="50" cy="22" r="3" fill="white"/>
          <circle cx="78" cy="50" r="3" fill="white"/>
          <circle cx="50" cy="78" r="3" fill="white"/>
          <circle cx="22" cy="50" r="3" fill="white"/>
        </svg>`;

export const SIGNUP_URL = "https://practiceos.pro/signup";

/** Site owner's Google tag. Inserted once, immediately after `<head>`, by renderPage. */
export const GOOGLE_TAG = `<script async src="https://www.googletagmanager.com/gtm.js?id=GTM-5FKPDRSF"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>`;

/**
 * HeyCatch analytics for this marketing site. There is no client bundler, so
 * the tag is an inline module pinned to the latest stable SDK (0.8.5).
 * Inserted once, directly after GOOGLE_TAG, on every HTML page.
 */
export const HEYCATCH_TAG = `<script type="module">
import { analytics } from "https://esm.sh/@heycatch/sdk@0.8.5";

analytics.init({
  projectKey: "hck_pk_M4zroAL5H29L3WMUWf7NaiPJm7iPPUq6",
  site: "landing",
  requestBatching: false,
  install: {
    framework: "web",
    agent: "cursor",
  },
});
</script>`;

export function postPath(slug: string): string {
  return `/blog/${encodeURIComponent(slug)}`;
}

export function absoluteUrl(path: string, origin: string = SITE_ORIGIN): string {
  const base = PUBLIC_ORIGINS.has(origin) ? origin : SITE_ORIGIN;
  return `${base}${path}`;
}

function blogLink(current: boolean): string {
  return current ? '<a href="/blog" aria-current="page">Blog</a>' : '<a href="/blog">Blog</a>';
}

export interface PageOptions {
  title: string;
  description: string;
  canonicalPath: string;
  ogType: "website" | "article";
  showBlogLink: boolean;
  blogCurrent?: boolean;
  body: string;
  extraHead?: string;
  robots?: string;
  ogImage?: string;
  origin?: string;
}

export function renderPage(options: PageOptions): string {
  const canonical = options.canonicalPath ? absoluteUrl(options.canonicalPath, options.origin) : "";
  const title = escapeHtml(options.title);
  const description = escapeHtml(options.description);
  const blog = options.showBlogLink ? blogLink(Boolean(options.blogCurrent)) : "";
  const robots = options.robots ? `<meta name="robots" content="${escapeHtml(options.robots)}" />` : "";
  const ogImage = options.ogImage ? `<meta property="og:image" content="${escapeHtml(options.ogImage)}" />` : "";
  const extra = options.extraHead ?? "";
  const canonicalTag = canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}" />` : "";
  const ogUrl = canonical ? `<meta property="og:url" content="${escapeHtml(canonical)}" />` : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
${GOOGLE_TAG}
${HEYCATCH_TAG}
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <meta name="description" content="${description}" />
  ${canonicalTag}
  <meta property="og:title" content="${title}" />
  <meta property="og:description" content="${description}" />
  <meta property="og:type" content="${options.ogType}" />
  ${ogUrl}
  ${ogImage}
  <meta name="theme-color" content="#0D6EFD" />
  ${robots}
  ${extra}
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="/site.css" />
</head>
<body>
  <nav>
    <div class="nav-inner">
      <a href="/" class="nav-logo">
        ${NAV_LOGO}
        <span>Practice<span class="os">OS</span></span>
      </a>
      <div class="nav-links">
        <a href="/#how-it-works">How It Works</a>
        <a href="/#features">Features</a>
        <a href="/#pricing">Pricing</a>
        ${blog}
        <a href="https://practiceos.pro/login" class="btn-nav" target="_blank" rel="noopener">Sign In</a>
      </div>
    </div>
  </nav>
  ${options.body}
  <footer>
    <div class="footer-inner">
      <a href="/" class="footer-logo">
        ${FOOTER_LOGO}
        <span>Practice<span style="color:#0D6EFD">OS</span></span>
      </a>
      <p class="footer-tagline">Your practice built for you.</p>
      <div class="footer-links">
        ${blog}
        <a href="https://practiceos.pro" target="_blank" rel="noopener">App</a>
        <a href="https://practiceos.pro/pricing" target="_blank" rel="noopener">Pricing</a>
        <a href="https://practiceos.pro/login" target="_blank" rel="noopener">Sign In</a>
        <a href="${SIGNUP_URL}" target="_blank" rel="noopener">Sign Up</a>
        <a href="mailto:support@practiceos.pro">Contact</a>
      </div>
      <p class="footer-copy">&copy; 2026 PracticeOS. All rights reserved.</p>
    </div>
  </footer>
</body>
</html>
`;
}

export const POST_CTA = `<section class="cta-banner">
    <div class="section-inner">
      <h2>Ready to coach smarter?</h2>
      <p>Start with one free practice plan. No credit card required.</p>
      <a href="${SIGNUP_URL}" target="_blank" rel="noopener" class="btn-primary">
        Create Your Free Plan &rarr;
      </a>
    </div>
  </section>`;

export function injectBlogLinks(html: string): string {
  const link = '<a href="/blog">Blog</a>';
  return html.replace("<!-- blog-nav -->", link).replace("<!-- blog-footer -->", link);
}
