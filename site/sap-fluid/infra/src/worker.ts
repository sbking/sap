import { domain } from "./domain.ts"

interface Env {
  readonly ASSETS: { fetch(request: Request): Promise<Response> }
}

function cachePolicy(path: string) {
  if (path.endsWith(".html")) return "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400"
  if (path.startsWith("/assets/") || path.startsWith("/fonts/")) return "public, max-age=31536000, immutable"
  return "public, max-age=86400"
}

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url)
    const { pathname, search } = url

    function respond(response: Response, cache = "no-store") {
      const headers = new Headers(response.headers)
      headers.set("cache-control", cache)
      headers.set("x-content-type-options", "nosniff")
      headers.set("referrer-policy", "strict-origin-when-cross-origin")
      return new Response(request.method === "HEAD" ? null : response.body, {
        status: response.status, statusText: response.statusText, headers,
      })
    }

    if (domain.aliases.includes(url.hostname)) {
      return respond(Response.redirect(`https://${domain.name}${pathname}${search}`, 301))
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return respond(new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } }))
    }
    if (pathname === "/health") return respond(Response.json({ ok: true }))

    const asset = pathname === "/" ? new Request(new URL("/index.html", url), request) : request
    const response = await env.ASSETS.fetch(asset)
    if (!response.ok && response.status !== 304) return respond(response)

    const reply = respond(response, cachePolicy(pathname === "/" ? "/index.html" : pathname))
    if (pathname.endsWith(".wasm")) reply.headers.set("content-type", "application/wasm")
    return reply
  },
}
