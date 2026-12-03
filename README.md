# PracticeOS marketing site

Static marketing site for [practiceos.info](https://www.practiceos.info). Sign-ups stay on the app at [practiceos.pro](https://practiceos.pro).

The homepage is a static page. `/blog` and `/blog/{slug}` are rendered by a Cloudflare Worker that reads published articles from the HeyCatch API. The Worker revalidates every two minutes, so a new article shows up without a redeploy.

## Local development

```bash
npm install
cp .env.example .dev.vars
npm run dev
```

Put the HeyCatch key in `.dev.vars` as `HEYCATCH_API_KEY`. Wrangler loads that file into the Worker. It is gitignored. With the variable unset, `/blog` returns 200 and “No articles yet.”

```bash
npm test
npm run build
```

## HEYCATCH_API_KEY

The key is a server runtime secret. The Worker sends it as the `key` query parameter to `https://api.heycatch.ai/v1` and does not put it in HTML, JavaScript, or cache keys.

Do not add it to `wrangler.jsonc`, and do not commit `.env` or `.dev.vars`.

### Production (Cloudflare Workers)

This site deploys as the Worker **practiceos-marketing** (`npx wrangler deploy`), with static files from `public/` and blog routes from `src/index.ts`.

Set the secret on the Worker, not as a build-time variable. A value that exists only in the build environment is not available as `env.HEYCATCH_API_KEY` when a request comes in.

Dashboard:

1. Open [Cloudflare](https://dash.cloudflare.com) → **Workers & Pages** → **practiceos-marketing**.
2. Go to **Settings** → **Variables and Secrets**.
3. Add a variable named `HEYCATCH_API_KEY`.
4. Choose type **Secret** (encrypted), paste the `hck_lv_…` key from HeyCatch → Settings → Integrations, and save.
5. Deploy the Worker so the new secret is on the version serving [www.practiceos.info](https://www.practiceos.info).

CLI, from this repo, after `npx wrangler login`:

```bash
npx wrangler secret put HEYCATCH_API_KEY
```

Paste the key when prompted. Wrangler stores it as an encrypted secret and deploys a new version. The terminal input is not written into the repo.

After the deploy is live, confirm `https://www.practiceos.info/blog` lists posts, then go back to HeyCatch and click “I've done it”.
