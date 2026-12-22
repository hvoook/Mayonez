# MazingVPN Cloudflare Mirror

Cloudflare Worker source for the MazingVPN subscription mirror.

The existing PythonAnywhere application remains the source of truth for accounts,
subscription tokens, and server configurations. This Worker does not create,
store, or modify customer records. It forwards subscription requests to the
main application and returns its response to the VPN client.

## Upstream

The configured upstream is:

```
https://mazingservice.eu.pythonanywhere.com
```

The Worker forwards requests using the same path and query string. For example:

```
GET https://YOUR-WORKER-HOST/sub/EXISTING_TOKEN
  -> GET https://mazingservice.eu.pythonanywhere.com/sub/EXISTING_TOKEN
```

**Important:** the main application must serve subscription links at
`/sub/<token>`. The public homepage could not be checked from this setup, so
verify this path against one existing subscription URL before switching clients
to the mirror. If your current subscription URL uses another path, change the
Worker route/mapping to that exact path first.

## Files

- `worker.js` - subscription proxy and upstream health check.
- `wrangler.toml` - Worker name, entry point, compatibility date, and upstream URL.
- `package.json` - local development and deployment commands.
- `.gitignore` - excludes local Wrangler state and secrets.

## Deploy to Cloudflare

1. Install Node.js (LTS).
2. In this folder run `npm install`.
3. Sign in: `npx wrangler login`.
4. Deploy: `npm run deploy`.

The upstream URL is already set in `wrangler.toml`. It can also be overridden
in the Cloudflare dashboard under **Worker -> Settings -> Variables and Secrets**.
Do not put subscription tokens, customer databases, API keys, or private keys
in this repository.

## Test

Start a local Worker:

```sh
npm run dev
```

Check the deployed Worker:

```
https://YOUR-WORKER-HOST/__upstream_check
```

A successful health check returns JSON with `ok: true`. Then test a real,
existing subscription token privately:

```
https://YOUR-WORKER-HOST/sub/EXISTING_TOKEN
```

Compare its response with the same path on the PythonAnywhere origin. Confirm
that the client receives the same subscription body and relevant headers before
changing any customer subscription URLs.

## Behavior

- Proxies GET and HEAD requests under `/sub/<token>`.
- Preserves query strings, response body, status, and non-hop-by-hop headers.
- Rewrites same-origin upstream redirects to the mirror hostname.
- Exposes `/__upstream_check` for a basic origin health check.
- Does not cache subscription responses or persist customer data.
