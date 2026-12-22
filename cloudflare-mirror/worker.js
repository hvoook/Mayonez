/**
 * MazingVPN Cloudflare subscription mirror.
 *
 * Required Worker variable:
 *   UPSTREAM_BASE_URL = origin of the existing MazingVPN server,
 *   for example https://your-app.example.com (do not include /sub).
 *
 * Routes:
 *   GET|HEAD /sub/<token>  -> forwards to the upstream subscription endpoint.
 *   GET      /__upstream_check -> checks whether the upstream server responds.
 */

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
]);

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
}

function getUpstreamBase(env) {
  // The upstream URL is public and has a safe default, so the mirror still works
  // if the dashboard deployment is missing the optional Worker variable.
  const value = env?.UPSTREAM_BASE_URL || "https://mazingservice.eu.pythonanywhere.com";
  if (!value) {
    throw new Error("Worker variable UPSTREAM_BASE_URL is not configured.");
  }

  const parsed = new URL(value);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("UPSTREAM_BASE_URL must use http:// or https://.");
  }

  parsed.pathname = parsed.pathname.replace(/\/+$/, "") + "/";
  parsed.search = "";
  parsed.hash = "";
  return parsed;
}

function copyRequestHeaders(source) {
  const headers = new Headers();

  for (const [name, value] of source.entries()) {
    if (!HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
      headers.set(name, value);
    }
  }

  return headers;
}

function copyResponseHeaders(source, mirrorUrl, upstreamBase) {
  const headers = new Headers();

  for (const [name, value] of source.entries()) {
    if (!HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
      headers.set(name, value);
    }
  }

  // Keep redirects on the mirror hostname when the upstream redirects
  // to another URL on its own hostname.
  const location = headers.get("location");
  if (location) {
    try {
      const redirectUrl = new URL(location, upstreamBase);
      if (redirectUrl.origin === upstreamBase.origin) {
        const publicUrl = new URL(mirrorUrl);
        publicUrl.pathname = redirectUrl.pathname;
        publicUrl.search = redirectUrl.search;
        publicUrl.hash = redirectUrl.hash;
        headers.set("location", publicUrl.toString());
      }
    } catch {
      // Preserve an unusual Location header unchanged.
    }
  }

  // Subscription clients may read these headers cross-origin.
  headers.set("access-control-allow-origin", "*");
  headers.set("access-control-expose-headers", "*");
  return headers;
}

async function checkUpstream(upstreamBase) {
  const response = await fetch(upstreamBase.toString(), {
    method: "GET",
    redirect: "manual",
    headers: {
      "user-agent": "MazingVPN-Mirror-HealthCheck/1.0",
      "cache-control": "no-cache",
    },
  });

  try {
    await response.body?.cancel();
  } catch {
    // The status code is enough for this health check.
  }

  return jsonResponse({
    ok: response.status >= 200 && response.status < 500,
    upstream_status: response.status,
    upstream: upstreamBase.origin,
  }, response.status >= 500 ? 502 : 200);
}

function isBrowserPageRequest(request, url) {
  const accept = request.headers.get("accept") || "";
  return url.searchParams.get("raw") !== "1" && accept.toLowerCase().includes("text/html");
}

function subscriptionLandingPage(subscriptionUrl) {
  const safeUrl = JSON.stringify(subscriptionUrl).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#090d18">
  <title>MazingVPN · Подписка</title>
  <style>
    *{box-sizing:border-box}
    body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 0%,#172b50 0,#0b1222 42%,#070a12 100%);color:#f5f7ff;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    main{width:min(100%,440px);padding:34px 26px 28px;border:1px solid rgba(255,255,255,.12);border-radius:26px;background:rgba(13,20,36,.88);box-shadow:0 24px 80px rgba(0,0,0,.38);text-align:center}
    .logo{width:58px;height:58px;margin:0 auto 20px;display:grid;place-items:center;border-radius:18px;background:linear-gradient(145deg,#367dff,#744cff);font-size:27px;font-weight:800;box-shadow:0 10px 30px #245dca55}
    .eyebrow{color:#8eafff;font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase}
    h1{margin:10px 0 9px;font-size:28px;letter-spacing:-.7px}
    p{margin:0;color:#aab5ca;font-size:15px;line-height:1.6}
    button{width:100%;margin-top:27px;padding:16px 20px;border:0;border-radius:14px;background:linear-gradient(100deg,#347cff,#7455f5);color:white;font-size:16px;font-weight:700;cursor:pointer;box-shadow:0 10px 28px #356cf044}
    button:active{transform:scale(.985)}
    .hint{margin-top:16px;font-size:12px;color:#77849c}
    .status{min-height:18px;margin-top:12px;color:#8fb4ff;font-size:13px}
  </style>
</head>
<body>
  <main>
    <div class="logo">M</div>
    <div class="eyebrow">MazingVPN</div>
    <h1>Ваша подписка готова</h1>
    <p>Нажмите кнопку, чтобы скопировать ссылку подписки. Затем добавьте её в приложение для подключения.</p>
    <button id="connect" type="button">Подключиться</button>
    <div class="status" id="status" role="status"></div>
    <div class="hint">Ссылка защищена. Не передавайте её другим.</div>
  </main>
  <script>
    const subscriptionUrl = ${safeUrl};
    document.getElementById("connect").addEventListener("click", async () => {
      const status = document.getElementById("status");
      try {
        await navigator.clipboard.writeText(subscriptionUrl);
        status.textContent = "Ссылка скопирована. Вставьте её в VPN-приложение.";
      } catch {
        const field = document.createElement("textarea");
        field.value = subscriptionUrl;
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand("copy");
        field.remove();
        status.textContent = copied ? "Ссылка скопирована. Вставьте её в VPN-приложение." : "Не удалось скопировать ссылку. Откройте её в браузере ещё раз.";
      }
    });
  </script>
</body>
</html>`;
}

async function proxySubscription(request, mirrorUrl, upstreamBase) {
  const incomingUrl = new URL(request.url);
  const isConnectRoute = incomingUrl.pathname.startsWith("/connect/");
  const upstreamPath = isConnectRoute
    ? incomingUrl.pathname.replace(/^\/connect\//, "/sub/")
    : incomingUrl.pathname;
  const upstreamUrl = new URL(
    upstreamPath + incomingUrl.search,
    upstreamBase
  );

  const method = request.method.toUpperCase();

  // Browser navigation gets a landing page; subscription clients keep raw data.
  if (method === "GET" && isBrowserPageRequest(request, incomingUrl)) {
    const subscriptionUrl = new URL(incomingUrl.toString());
    subscriptionUrl.pathname = upstreamPath;
    subscriptionUrl.searchParams.delete("raw");
    return new Response(subscriptionLandingPage(subscriptionUrl.toString()), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  }
  const init = {
    method,
    headers: copyRequestHeaders(request.headers),
    redirect: "manual",
  };

  if (method !== "GET" && method !== "HEAD") {
    init.body = request.body;
  }

  const upstreamResponse = await fetch(upstreamUrl.toString(), init);
  const headers = copyResponseHeaders(
    upstreamResponse.headers,
    mirrorUrl,
    upstreamBase
  );

  const bodyForbidden = method === "HEAD"
    || upstreamResponse.status === 204
    || upstreamResponse.status === 304;

  return new Response(bodyForbidden ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();

    if (url.pathname === "/__upstream_check") {
      if (method !== "GET") {
        return jsonResponse({ error: "Method not allowed" }, 405);
      }

      try {
        const upstreamBase = getUpstreamBase(env);
        return await checkUpstream(upstreamBase);
      } catch (error) {
        return jsonResponse({
          ok: false,
          error: error instanceof Error ? error.message : "Upstream check failed",
        }, 503);
      }
    }

    const isSubscriptionRoute =
      (url.pathname.startsWith("/sub/") && url.pathname.length > 5)
      || (url.pathname.startsWith("/connect/") && url.pathname.length > 9);

    if (!isSubscriptionRoute) {
      return jsonResponse({
        error: "Not found",
        usage: "/connect/<subscription-token> or /sub/<subscription-token>",
      }, 404);
    }

    if (method !== "GET" && method !== "HEAD") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    let upstreamBase;
    try {
      upstreamBase = getUpstreamBase(env);
    } catch (error) {
      return jsonResponse({
        error: error instanceof Error ? error.message : "Mirror is not configured",
      }, 503);
    }

    try {
      return await proxySubscription(request, url.toString(), upstreamBase);
    } catch (error) {
      return jsonResponse({
        error: "Upstream request failed",
        message: error instanceof Error ? error.message : "Unknown network error",
      }, 502);
    }
  },
};
