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
  const value = env.UPSTREAM_BASE_URL;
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

async function proxySubscription(request, mirrorUrl, upstreamBase) {
  const incomingUrl = new URL(request.url);
  const upstreamUrl = new URL(
    incomingUrl.pathname + incomingUrl.search,
    upstreamBase
  );

  const method = request.method.toUpperCase();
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

    if (!url.pathname.startsWith("/sub/") || url.pathname.length <= 5) {
      return jsonResponse({
        error: "Not found",
        usage: "/sub/<subscription-token>",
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
