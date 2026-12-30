import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Alchemy from "alchemy"
import * as RemovalPolicy from "alchemy/RemovalPolicy"
import { Effect } from "effect"

import { domain } from "./src/domain.ts"

export default Alchemy.Stack(
  "SapLang",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* website() {
    const stage = yield* Alchemy.Stage
    const isProd = stage === "prod"
    const worker = yield* Cloudflare.Worker("Website", {
      name: isProd ? "saplang" : `saplang-${stage}`,
      main: "./src/worker.ts",
      compatibility: { date: "2026-12-27", flags: ["no_nodejs_compat"] },
      assets: { directory: "../dist", htmlHandling: "none", runWorkerFirst: true },
      domain: isProd ? domain : null,
      workersDev: !isProd,
    }).pipe(RemovalPolicy.protect(isProd))
    return { name: worker.workerName, url: worker.url }
  }),
)
