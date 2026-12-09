import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "cfis",
    entrypoint: "vinext/server/fetch-handler",
    // 本機 workerd 目前最新只支援到 2026-10-30
    compatibilityDate: "2026-10-30",
    compatibilityFlags: ["nodejs_compat"],
    // Smart Placement：存一格要來回資料庫（TiDB，AWS 東京）好幾趟，
    // 讓 Cloudflare 把 Worker 放到離資料庫近的機房，每一趟就從幾十毫秒變成幾毫秒。
    // 部署後要有一些流量、過十幾分鐘才會生效。
    placement: { mode: "smart" },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      DATABASE_URL: bindings.secret(),
      // 拍照辨識核定通知單用（Claude API）；沒設定時拍照辨識會提示要設定，其他功能照常
      ANTHROPIC_API_KEY: bindings.secret(),
    },
  }),
});
