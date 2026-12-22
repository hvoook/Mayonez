# MazingVPN Cloudflare Mirror

This folder contains the Cloudflare Worker used as a subscription-link mirror.
It is separate from the main Flask/PythonAnywhere application.

## What it does

- Accepts subscription requests at `/sub/<token>`.
- Forwards the same path and query string to the configured upstream server.
- Preserves the upstream response body, status and subscription headers.
- Supports conditional requests and HEAD requests.
- Exposes `/__upstream_check` to check whether the upstream server responds.
- Does not store subscription tokens or customer data.

## Required configuration

Set the Worker variable `UPSTREAM_BASE_URL` in Cloudflare:

1. Open the `mazingvpn-mirror` Worker.
2. Open **Settings -> Variables and Secrets**.
3. Add a text variable named `UPSTREAM_BASE_URL`.
4. Set its value to the base address of the existing MazingVPN server, for example `https://your-app.example.com`.
5. Do not add `/sub` or a subscription token to the value.
6. Save and deploy the Worker.

The real upstream hostname must be the one used by the currently working MazingVPN installation. Do not leave the example hostname in place.

## Deploy

From this directory, with Wrangler authenticated:

```sh
npx wrangler deploy
```

Or paste the contents of `worker.js` into the Cloudflare Worker editor and deploy it there.

## Test

Open:

```
https://YOUR-WORKER-HOST/__upstream_check
```

A successful check returns JSON with `ok: true` and the upstream HTTP status.

Then test a real subscription URL:

```
https://YOUR-WORKER-HOST/sub/REAL_SUBSCRIPTION_TOKEN
```

Use an existing test subscription token. Do not publish real customer tokens in GitHub, screenshots, or support messages.

## Important

GitHub stores the Worker source. It does not deploy the Worker automatically unless a deployment workflow is configured. The Worker also needs the correct `UPSTREAM_BASE_URL` value in Cloudflare before subscription requests can work.
