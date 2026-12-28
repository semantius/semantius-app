# Docker — SPA-only, runtime-configurable image

A single, environment-agnostic image of the web SPA, served by **nginx**. Built
**once**, configured **at container start** — no rebuild to point it at a
different API, tenant, or OAuth provider.

This image serves **only the SPA**. It has no reverse proxy: the app talks
directly to whatever absolute `VITE_API_BASE_URL` you configure. If you need one
published port to also front `/api` and `/api-docs` on sibling containers, put
your own reverse proxy in front of it.

## How it works

Vite normally inlines `VITE_*` variables into the JS bundle at build time,
binding a build to one environment. This image breaks that binding:

1. The app reads config from a global `window.__ENV__`, loaded from `/config.js`
   before the bundle (via `apps/web/src/lib/runtimeEnv.ts`).
2. The committed `apps/web/public/config.js` holds only placeholder tokens, so
   **local dev and Vercel/Cloudflare builds are unchanged** — they ignore the
   placeholders and use Vite's build-time values.
3. At container start, [`docker-entrypoint.sh`](docker-entrypoint.sh) — installed
   as `/docker-entrypoint.d/40-gen-config.sh`, which the nginx image runs before
   launching nginx — calls [`gen-config.sh`](gen-config.sh) to regenerate
   `/usr/share/nginx/html/config.js` from the container environment, so the
   running app uses real values.

Value precedence per key:

```
real env var  >  docker/.env  >  built-in default
```

## Two ways to run

There are two independent modes — pick one:

### A. Develop — build from your working tree and run (local)

```bash
docker/build.sh          # build the LOCAL image (semantius-app:local) — does NOT publish
docker/start.sh          # run the local image (does NOT rebuild) → http://localhost:7070
docker/logs.sh           # follow logs
docker/stop.sh           # stop but KEEP the container (restart with start.sh)
docker/delete.sh         # stop AND delete the container (keeps the image)
```

### B. Run a release — pull and run the PUBLISHED image (GHCR)

```bash
docker/start-published.sh            # pull ghcr.io/…:latest and run → http://localhost:7070
TAG=v1.2.3 docker/start-published.sh # or pin a specific release tag
docker/stop.sh                       # stop (keep) · docker/delete.sh to delete
```

`build.sh` / `start.sh` never push anything. **Publishing happens only in CI**
when a `v*` tag is pushed (see below). The local build is tagged
`semantius-app:local`; the published image is `ghcr.io/semantius/semantius-app`.

The host port defaults to **7070**; override with `WEB_PORT` (env var or a line
in `docker/.env`), e.g. `WEB_PORT=9000 docker/start.sh`.

### Stop / delete

```bash
docker/stop.sh                       # stop but KEEP it → restart with docker/start.sh
docker/delete.sh                     # stop AND delete the container (network too)
docker rm -f semantius-app           # delete directly by container name
docker rmi semantius-app:local       # also delete the local image
```

### Plain Docker (no compose)

```bash
docker build -f docker/Dockerfile -t semantius-app:local .
docker run -p 7070:80 --env-file docker/.env semantius-app:local
```

### HTTPS

nginx here listens on plain HTTP (`:80`) only — terminate TLS in front of it
(Dokploy, Cloudflare, a load balancer, or a reverse proxy).

## Configuration

Copy the template and edit it (git-ignored; holds your real values):

```bash
cp docker/.env.example docker/.env
```

Key variables (see `.env.example` for the full list and comments):

| Variable | Purpose |
| --- | --- |
| `VITE_OAUTH_CONFIG` | OIDC discovery URL. When set, the SPA fetches it at runtime and fills the OAuth endpoints below. |
| `VITE_OAUTH_CLIENT_ID` | OAuth client id. |
| `VITE_API_BASE_URL` | PostgREST API base URL. |
| `VITE_OAUTH_*_ENDPOINT` | OAuth endpoints — **usually leave blank** and let `VITE_OAUTH_CONFIG` resolve them; set to override. |
| `VITE_CONTROL_PLANE_URL` / `VITE_CONTROL_PLANE_ORG` | Optional control-plane tenant lookup. |
| `VITE_APP_FEATURES` | Optional feature flags, comma-separated (items are trimmed). On the control plane, the tenant plan's `entitlements` are added. |
| `VITE_BACKEND_TYPE` | Account-menu flavor: `cloud` (default), `self_hosted`, or `custom`. `self_hosted` also hides the API Keys card on the settings page. |
| `VITE_UI_CUSTOMIZER` | Single-line JSON: the account menu (required with `VITE_BACKEND_TYPE=custom`) and the `locales` registration for extra languages. |
| `VITE_TRANSLATE_MODE` | Translate mode: `off` (default), `prod` (per-language override records on this deployment's own API, in-app editing for users holding `translations.edit`), or `stage` (a host that holds a copy of the language files and records what the app cannot translate). |
| `VITE_TRANSLATE_API_URL` | The translate target's base url, answering `GET/POST {base}/translations`. Unset = this deployment's own API. Required with `VITE_TRANSLATE_MODE=stage`. |

**No tracking.** The published image contains no tracking or monitoring. The app's
optional PostHog support (`VITE_POSTHOG_KEY`) is compiled in at build time, so
setting that variable on the container has no effect.

**`VITE_OAUTH_CONFIG` shortcut:** instead of setting each `VITE_OAUTH_*_ENDPOINT`,
point `VITE_OAUTH_CONFIG` at a `.well-known/openid-configuration` URL. The **app**
fetches it at boot and maps `authorization_endpoint`, `token_endpoint`,
`userinfo_endpoint`, `end_session_endpoint`, and `scopes_supported` to the
matching config (only the ones you left blank). Discovery runs in the SPA —
not in `gen-config.sh` — so it works the same in dev/Vercel/Cloudflare/Docker and
the container just passes plain env vars. If the discovery URL is unreachable at
boot, the app shows a blocking configuration-error screen.

### Providing config

Any standard mechanism works — `gen-config.sh` just reads the process env:

- **Compose:** `env_file` in `docker-compose.yml` loads `docker/.env`.
- **docker run:** `--env-file docker/.env` or `-e VITE_API_BASE_URL=…`.
- **Docker secrets / configs:** mount a file and set `ENV_FILE=/path`.
- **Kubernetes / Dokploy / any PaaS:** set plain env vars — **no `.env` file needed**.

### Plain env vars (Dokploy and other PaaS)

The `.env` file is optional. Point the platform at the GHCR image and set the
variables directly; `gen-config.sh` reads them at container start. Recommended:
also set **`ENV_FILE=/dev/null`** so the image's baked demo defaults are ignored
and the config comes solely from your env vars.

Minimal set for a template:

```
ENV_FILE=/dev/null
VITE_API_BASE_URL=https://api.example.com
VITE_OAUTH_CLIENT_ID=your-client-id
# either resolve the OAuth endpoints from discovery…
VITE_OAUTH_CONFIG=https://your-idp/.well-known/openid-configuration
# …or set them explicitly instead of VITE_OAUTH_CONFIG:
# VITE_OAUTH_AUTH_ENDPOINT=…  VITE_OAUTH_TOKEN_ENDPOINT=…  VITE_OAUTH_USERINFO_ENDPOINT=…
```

Optional extras as needed: `VITE_CONTROL_PLANE_URL`, `VITE_CONTROL_PLANE_ORG`,
`VITE_CUBE_API_URL`, `VITE_APP_FEATURES`, `VITE_API_TYPE`, `VITE_SUPABASE_APIKEY`,
`VITE_OAUTH_AUDIENCE`, `VITE_OAUTH_SCOPE`, `VITE_OAUTH_LOGOUT_ENDPOINT`,
`VITE_OAUTH_LOGOUT_REDIRECT`, `VITE_OAUTH_REDIRECT_URI`,
`VITE_BACKEND_TYPE`, `VITE_UI_CUSTOMIZER`, `VITE_TRANSLATE_MODE`, `VITE_TRANSLATE_API_URL`.

**Account menu.** `VITE_BACKEND_TYPE` picks the built-in menu — `cloud` (default,
links to app.semantius.com) or `self_hosted` (Account → `/idp/account`, User
Manager → `/idp/admin`, the latter shown only to users with the `admin`
permission — and both `target: redirect`, since `/idp/*` is served by the
identity provider, not by this image).
`self_hosted` also hides the API Keys card on the settings page, because nothing
in a self-hosted stack exchanges those keys; the identity provider's own keys are
the supported path there.
Set it to `custom` and supply `VITE_UI_CUSTOMIZER` to define your own; `{orgid}`
in a url is replaced with the org slug, and each entry takes an optional
`"target"` — `default` (in-app routing), `redirect` (full page load, same tab) or
`newtab`. `redirect` is required for any same-origin path a *different* server
answers, or the SPA's catch-all route swallows it and shows a 404 until the user
refreshes. The `.env` file is parsed line by line, so the JSON **must be on one
line**:

```
VITE_BACKEND_TYPE=custom
VITE_UI_CUSTOMIZER='{"user":{"menu":[{"title":"Account","url":"/idp/account","target":"redirect"},{"title":"Admin","url":"/idp/admin","permission":"admin","target":"redirect"}]}}'
```

A bad value or malformed JSON stops boot with a configuration-error screen.

**Languages.** The image ships every language under
`/usr/share/nginx/html/locales/<code>.json` — one flat file per language, the
shape of `/locales/schema.json` served by the same image — and an operator
replaces or adds one without rebuilding: put the file there (a mounted volume
or a `COPY` in your own layer). A NEW language is named in the same
`VITE_UI_CUSTOMIZER` JSON that configures the account menu:

```
VITE_UI_CUSTOMIZER='{"locales":{"default":"de-DE","available":[{"code":"fr-FR","name":"Français","url":"/locales/fr-FR.json"}]}}'
```

`url` defaults to `/locales/<code>.json`; `name` is the language's own name for
itself; `locales.default` is what a browser with no saved preference gets and
never overrides a user's own choice. The image serves `/locales/` with
`Cache-Control: no-cache` and a real 404 for a missing file, so editing a
translation needs only a reload and a typo in a filename is visible in the
network tab rather than silently loading the SPA's own HTML. `locales` and
`user` are independent — registering a language does **not** require
`VITE_BACKEND_TYPE=custom`.

The app's translate mode (root README, "Translate mode") needs somewhere to
write, which is `VITE_TRANSLATE_MODE`: `prod` keeps per-language override
records on this deployment's own API (`GET/POST /translations`, once the
backend answers it) and offers in-app editing to users holding
`translations.edit`; `stage` points `VITE_TRANSLATE_API_URL` at a host that holds
a copy of the language files and records every string the app cannot
translate. Unset (`off`) the mode is not offered at all. Editing the files under
`/locales/` by hand, or with the `i18n` scripts, stays the other way in.

### Adjusting a running deployment

Edit `docker/.env`, then `docker compose -f docker/docker-compose.yml restart`.
`config.js` is regenerated on the next start — no rebuild.

## CI / GitHub Container Registry

`.github/workflows/docker-publish.yml` builds and pushes **this** image (it
points at `docker/Dockerfile`) to `ghcr.io/semantius/semantius-app` when a
**`v*` tag** is pushed (e.g. `v1.2.3`), tagging `1.2.3`, `1.2`, and `latest`. It
publishes a **multi-arch** manifest (`linux/amd64` + `linux/arm64`), so it runs
on x64 and ARM hosts alike (cloud VMs, Apple Silicon / Windows-on-ARM via Docker
Desktop, Graviton, Pi). The arm64 leg builds under QEMU emulation, so CI is
slower than a single-arch build. Pull and run it exactly like the local image:

```bash
docker run -p 7070:80 --env-file docker/.env ghcr.io/semantius/semantius-app:latest
```

Cut a release with the helper. It lives at the **repository root**, not here —
nothing about cutting a release builds or pushes an image, so `docker/` was a
place nobody looked:

```bash
./release.sh v0.1.3          # prompts for confirmation; -y to skip
./release.sh v0.2.0-rc.1     # pre-release: no :0.2, no :latest
```

It bumps the version in the root `package.json` and in `apps/web/package.json`
(the app the image ships; the two always agree), commits that, then creates a
tag (signed if this machine has a signing key, annotated otherwise) and pushes
it — the tag push is the whole trigger. It refuses to run on a dirty tree, on a branch whose
HEAD isn't pushed, on a tag that already exists locally or on origin, or on a
version that isn't newer than the latest tag. It builds and pushes nothing
locally; publishing happens entirely in CI.

CI then does three things: builds the multi-arch image, pushes it to GHCR, and
**creates the GitHub Release**. A pushed tag does not become a Release on its own —
they are separate objects, which is why the Releases page stayed empty before the
`Create GitHub Release` step existed.

Before any of that, a `version` guard job checks in about thirty seconds that the
tag is a version and that **`package.json` agrees with it**, failing the release
if not. That check is why the bump exists: the SPA reports no version at runtime,
so the tag is the only record of what an image contains, and a tree that says
0.1.0 under a tag that says 0.1.2 makes that record a lie. (v0.1.1 and v0.1.2
were both cut that way, before either the bump or the guard existed.)

A **`workflow_dispatch` rehearses and never publishes**: it builds both
architectures and warms the cache, answering "will v0.1.3 build for arm64?"
before there is a tag to answer it badly. Only a tag publishes.

Browse the published images here (Releases and Tags do **not** show them — the
zip/tar.gz on the Tags page are GitHub's automatic source archives, unrelated):

```
https://github.com/semantius/semantius-app/pkgs/container/semantius-app
```

A GHCR package is **private on first publish**, so `docker pull` will 403 for
anyone (and anonymously) until you flip it: package page → Package settings →
Change visibility → Public. One-time, per package.

## Files

| File | Role |
| --- | --- |
| `Dockerfile` | Multi-stage build (`node:22-slim` → `nginx:stable-alpine`). |
| `Dockerfile.dockerignore` | BuildKit ignore rules (kept beside the Dockerfile). |
| `gen-config.sh` | Generates `config.js` from env + `.env` (pure env→JS, no curl/jq). |
| `docker-entrypoint.sh` | Installed as `/docker-entrypoint.d/40-gen-config.sh`; runs `gen-config.sh` before nginx starts. |
| `nginx.conf` | Static serving + SPA fallback + cache headers + `/locales/` (no-cache, real 404). No proxy routes. |
| `docker-compose.yml` | LOCAL build/run definition. |
| `docker-compose.ghcr.yml` | Run the PUBLISHED GHCR image (no build). |
| `build.sh` / `start.sh` | Build / run the local image. |
| `start-published.sh` | Pull + run the published GHCR image. |
| `stop.sh` / `delete.sh` | Stop (keep) / stop + delete the container. |
| `logs.sh` | Follow container logs. |
| `.env.example` | Config template (committed). `.env` is your real values (git-ignored). |
