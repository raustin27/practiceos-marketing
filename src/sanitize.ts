import { HTMLElement, NodeType, parse, TextNode, type Node } from "node-html-parser";

const ALLOWED = new Set([
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "ul",
  "ol",
  "li",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "blockquote",
  "a",
  "strong",
  "em",
  "b",
  "i",
  "code",
  "pre",
  "br",
  "hr",
]);

const DROP = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "svg",
  "math",
  "textarea",
  "select",
  "option",
  "input",
  "button",
  "link",
  "meta",
  "base",
  "frame",
  "frameset",
  "applet",
  "canvas",
  "video",
  "audio",
  "source",
  "track",
  "img",
  "picture",
  "map",
  "area",
  "form",
]);

const VOID = new Set(["br", "hr"]);

const HEADING = new Set(["h2", "h3", "h4", "h5", "h6"]);

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeHref(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith("//") || /[\u0000-\u001f\s]/.test(trimmed)) return null;
  if (trimmed.startsWith("#") || trimmed.startsWith("/") || trimmed.startsWith("?") || trimmed.startsWith(".")) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") return url.href;
  } catch {
    if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
    return trimmed;
  }
  return null;
}

function safeId(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /[\u0000-\u001f\s"'<>]/.test(trimmed)) return null;
  return trimmed;
}

function cellSpan(value: string): string | null {
  return /^[1-9][0-9]{0,2}$/.test(value) ? value : null;
}

function serialize(node: Node): string {
  if (node.nodeType === NodeType.TEXT_NODE) return (node as TextNode).toString();
  if (node.nodeType === NodeType.COMMENT_NODE) return "";
  if (!(node instanceof HTMLElement)) return "";

  let tag = node.tagName.toLowerCase();
  if (DROP.has(tag)) return "";
  const inner = node.childNodes.map(serialize).join("");
  if (tag === "h1") tag = "h2";
  if (!ALLOWED.has(tag)) return inner;

  const attrs: string[] = [];
  if (HEADING.has(tag)) {
    const id = node.getAttribute("id");
    const safe = id ? safeId(id) : null;
    if (safe) attrs.push(`id="${escapeHtml(safe)}"`);
  }
  if (tag === "a") {
    const href = node.getAttribute("href");
    const safe = href ? safeHref(href) : null;
    if (!safe) return inner;
    attrs.push(`href="${escapeHtml(safe)}"`);
  }
  if (tag === "td" || tag === "th") {
    const colspan = node.getAttribute("colspan");
    const rowspan = node.getAttribute("rowspan");
    const safeCol = colspan ? cellSpan(colspan) : null;
    const safeRow = rowspan ? cellSpan(rowspan) : null;
    if (safeCol) attrs.push(`colspan="${safeCol}"`);
    if (safeRow) attrs.push(`rowspan="${safeRow}"`);
  }

  const attr = attrs.length ? ` ${attrs.join(" ")}` : "";
  if (VOID.has(tag)) return `<${tag}${attr}>`;
  return `<${tag}${attr}>${inner}</${tag}>`;
}

/** Allowlist sanitizer. Drops scripts, event handlers, and unsafe URLs. Keeps heading ids. */
export function sanitizeHtml(html: string): string {
  const root = parse(html, { comment: false });
  return root.childNodes.map(serialize).join("");
}

function headingText(heading: HTMLElement): string {
  return heading.text.replace(/\s+/g, " ").trim();
}

export function withTableOfContents(sanitizedHtml: string): string {
  const root = parse(`<div id="toc-root">${sanitizedHtml}</div>`, { comment: false });
  const container = root.querySelector("#toc-root");
  if (!container) return sanitizedHtml;

  const headings = container.querySelectorAll("h2").filter((heading) => {
    const id = heading.getAttribute("id");
    return Boolean(id) && id !== "faq";
  });
  if (headings.length === 0) return sanitizedHtml;

  const items = headings
    .map((heading) => {
      const id = heading.getAttribute("id") ?? "";
      return `<li><a href="#${escapeHtml(id)}">${escapeHtml(headingText(heading))}</a></li>`;
    })
    .join("");
  const toc = `<nav class="toc" aria-label="Table of contents"><h2>Table of contents</h2><ol>${items}</ol></nav>`;

  const takeaways = container
    .querySelectorAll("h2")
    .find((heading) => headingText(heading).toLowerCase() === "key takeaways");
  if (takeaways) {
    const next = takeaways.nextElementSibling;
    if (next && (next.tagName === "UL" || next.tagName === "OL")) next.insertAdjacentHTML("afterend", toc);
    else takeaways.insertAdjacentHTML("afterend", toc);
  } else {
    container.insertAdjacentHTML("afterbegin", toc);
  }
  return container.innerHTML;
}

export function prepareContent(html: string): string {
  try {
    return withTableOfContents(sanitizeHtml(html));
  } catch {
    return "";
  }
}
