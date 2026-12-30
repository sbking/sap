import assert from "node:assert/strict"
import { test } from "node:test"

import worker from "../src/worker.ts"

const origin = "https://saplang.com"
const html = "public, max-age=60, s-maxage=3600, stale-while-revalidate=86400"
const immutable = "public, max-age=31536000, immutable"
const daily = "public, max-age=86400"

async function send(path: string, method = "GET", fetch = async (_request: Request): Promise<Response> => {
  throw Error("Unexpected asset lookup")
}) {
  const response = await worker.fetch(new Request(new URL(path, origin), { method }), { ASSETS: { fetch } })
  assert.equal(response.headers.get("x-content-type-options"), "nosniff")
  assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin")
  if (method === "HEAD") assert.equal(response.body, null)
  return response
}

test("www preserves the full path and query at the HTTPS apex", async () => {
  const path = "//example.org/a%20b?q=a+b&q=%2F"
  const response = await send("http://www.saplang.com" + path)
  assert.equal(response.status, 301)
  assert.equal(response.headers.get("location"), origin + path)
})

test("only GET and HEAD reach the site", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    const response = await send("/health", method)
    assert.equal(response.status, 405)
    assert.equal(response.headers.get("allow"), "GET, HEAD")
  }
})

test("health is uncached JSON and supports HEAD", async () => {
  const response = await send("/health")
  assert.equal(response.status, 200)
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.deepEqual(await response.json(), { ok: true })
  assert.equal((await send("/health", "HEAD")).status, 200)
})

for (const [path, type, cache] of [
  ["/", "text/html", html],
  ["/index.html", "text/html", html],
  ["/assets/main.js", "text/javascript", immutable],
  ["/fonts/anton.woff2", "font/woff2", immutable],
  ["/wasm/sap_fork.wasm", "application/wasm", daily],
  ["/wasm/lease.capsule", "application/octet-stream", daily],
  ["/og.png", "image/png", daily],
] as const) {
  test(`${path} serves GET and HEAD with the expected cache and media type`, async () => {
    for (const method of ["GET", "HEAD"]) {
      const response = await send(path, method, async request => {
        assert.equal(request.url, origin + (path === "/" ? "/index.html" : path))
        assert.equal(request.method, method)
        return new Response("asset", { headers: {
          "content-type": path.endsWith(".wasm") ? "application/octet-stream" : type,
          etag: '"v1"',
        } })
      })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get("content-type"), type)
      assert.equal(response.headers.get("cache-control"), cache)
      assert.equal(response.headers.get("etag"), '"v1"')
      assert.equal(await response.text(), method === "GET" ? "asset" : "")
    }
  })
}

test("missing assets retain their error type and bypass the cache", async () => {
  const response = await send("/assets/missing.wasm", "GET", async () => new Response("missing", { status: 404 }))
  assert.equal(response.status, 404)
  assert.match(response.headers.get("content-type") ?? "", /^text\/plain/)
  assert.equal(response.headers.get("cache-control"), "no-store")
})
