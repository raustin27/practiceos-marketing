import assert from "node:assert/strict";
import test from "node:test";
import handler from "../src/index.ts";
import { canonicalHttpsRedirect, heycatchShortLinkLocation } from "../src/redirect.ts";

function request(url: string, headers: Record<string, string> = {}): Request {
  return new Request(url, { headers });
}

test("plain http on both hosts redirects to the https www url", () => {
  assert.equal(
    canonicalHttpsRedirect(request("http://www.practiceos.info/blog")),
    "https://www.practiceos.info/blog",
  );
  assert.equal(
    canonicalHttpsRedirect(request("http://practiceos.info/blog")),
    "https://www.practiceos.info/blog",
  );
  assert.equal(
    canonicalHttpsRedirect(request("http://www.practiceos.info/")),
    "https://www.practiceos.info/",
  );
  assert.equal(
    canonicalHttpsRedirect(request("http://practiceos.info/blog?page=2")),
    "https://www.practiceos.info/blog?page=2",
  );
});

test("https www is served, and local dev is not redirected", () => {
  assert.equal(canonicalHttpsRedirect(request("https://www.practiceos.info/blog")), null);
  assert.equal(canonicalHttpsRedirect(request("https://practiceos.info/blog")), null);
  assert.equal(canonicalHttpsRedirect(request("http://127.0.0.1:8787/blog")), null);
  assert.equal(canonicalHttpsRedirect(request("http://localhost:8787/")), null);
});

test("edge scheme headers redirect when the worker URL was already rewritten to https", () => {
  const forwarded = request("https://www.practiceos.info/blog", { "X-Forwarded-Proto": "http" });
  assert.equal(canonicalHttpsRedirect(forwarded), "https://www.practiceos.info/blog");
  const visitor = request("https://www.practiceos.info/blog", { "CF-Visitor": '{"scheme":"http"}' });
  assert.equal(canonicalHttpsRedirect(visitor), "https://www.practiceos.info/blog");
  const httpsVisitor = request("https://www.practiceos.info/", {
    "X-Forwarded-Proto": "https",
    "CF-Visitor": '{"scheme":"http"}',
  });
  assert.equal(canonicalHttpsRedirect(httpsVisitor), null);
});

test("heycatch short links redirect with the campaign query", async () => {
  for (const campaign of "abcdefghijklmnopqrstuvwxyz0123456789") {
    assert.equal(heycatchShortLinkLocation(`/${campaign}`), `/?utm_source=heycatch&utm_campaign=${campaign}`);
  }
  for (const path of ["/X", "/ab", "/a/", "/blog", "/", "/sitemap.xml", "/site.css", ""]) {
    assert.equal(heycatchShortLinkLocation(path), null, path);
  }

  const response = await handler.fetch(request("https://www.practiceos.info/x"), {} as never);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/?utm_source=heycatch&utm_campaign=x");
  assert.equal(await response.text(), "");

  const head = await handler.fetch(new Request("https://practiceos.pro/7", { method: "HEAD" }), {} as never);
  assert.equal(head.status, 302);
  assert.equal(head.headers.get("location"), "/?utm_source=heycatch&utm_campaign=7");
  assert.equal(await head.text(), "");

  const httpFirst = await handler.fetch(request("http://practiceos.info/x?extra=1"), {} as never);
  assert.equal(httpFirst.status, 301);
  assert.equal(httpFirst.headers.get("location"), "https://www.practiceos.info/x?extra=1");

  const withQuery = await handler.fetch(request("https://www.practiceos.info/x?extra=1"), {} as never);
  assert.equal(withQuery.status, 302);
  assert.equal(withQuery.headers.get("location"), "/?utm_source=heycatch&utm_campaign=x");
});

test("the worker answers plain http with a 301 and a body", async () => {
  const redirected = await handler.fetch(request("http://practiceos.info/blog"), {} as never);
  assert.equal(redirected.status, 301);
  assert.equal(redirected.headers.get("location"), "https://www.practiceos.info/blog");
  assert.match(await redirected.text(), /https:\/\/www\.practiceos\.info\/blog/);

  const root = await handler.fetch(request("http://www.practiceos.info/"), {} as never);
  assert.equal(root.status, 301);
  assert.equal(root.headers.get("location"), "https://www.practiceos.info/");
});
