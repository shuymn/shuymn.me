import { fileURLToPath } from "node:url";
import { defineConfig, isRunnableDevEnvironment, type Plugin, type ViteDevServer } from "vite";
import { loadSiteInputs } from "./scripts/site-inputs.ts";
import { tokensCss } from "./src/design/css.ts";
import type { OgCache } from "./src/core/site/model.ts";
import type { renderSite as RenderSite } from "./src/render.ts";

export const CLIENT_ENTRIES = { main: "src/client/main.ts", site: "src/design/site.css" } as const;
const repoRoot = fileURLToPath(new URL(".", import.meta.url));
const STYLESHEET_ID = /\/src\/design\/site\.css$/;

const contentTypes: Record<string, string> = {
  html: "text/html; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  png: "image/png",
};

function designTokens(): Plugin {
  return {
    name: "shuymn:design-tokens",
    transform(code, id) {
      if (!STYLESHEET_ID.test(id.split("?")[0] ?? "")) return null;
      return { code: `${tokensCss()}\n${code}`, map: null };
    },
  };
}

function lookup(files: ReadonlyMap<string, string | Uint8Array>, pathname: string) {
  const path = decodeURIComponent(pathname).replace(/^\/+/, "");
  for (const candidate of [path, path === "" ? "index.html" : `${path}.html`]) {
    const body = files.get(candidate);
    if (body !== undefined) return { file: candidate, body };
  }
  return undefined;
}

async function serveSite(server: ViteDevServer, ogCache: OgCache, url: string) {
  const environment = server.environments["ssr"];
  if (!environment || !isRunnableDevEnvironment(environment)) throw new Error("SSR environment is not runnable");
  const { renderSite } = await environment.runner.import<{ renderSite: typeof RenderSite }>("/src/render.ts");
  const inputs = await loadSiteInputs({ repoRoot, postsDir: `${repoRoot}posts` });
  const files = await renderSite({
    ...inputs,
    ogCache,
    assets: { scripts: ["/@vite/client", `/${CLIENT_ENTRIES.main}`], styles: [`/${CLIENT_ENTRIES.site}`] },
  });
  const found = lookup(files, new URL(url, "http://localhost").pathname);
  return found ? { status: 200, ...found } : { status: 404, file: "404.html", body: files.get("404.html") ?? "" };
}

function devSite(): Plugin {
  const ogCache: OgCache = new Map();
  return {
    name: "shuymn:dev-site",
    apply: "serve",
    configureServer(server) {
      return () => {
        server.middlewares.use((req, res, next) => {
          serveSite(server, ogCache, req.url ?? "/")
            .then(({ status, file, body }) => {
              res.statusCode = status;
              res.setHeader("Content-Type", contentTypes[file.split(".").pop() ?? ""] ?? "application/octet-stream");
              res.end(body);
            })
            .catch(next);
        });
      };
    },
  };
}

export default defineConfig({
  appType: "custom",
  publicDir: "public",
  plugins: [designTokens(), devSite()],
  build: {
    outDir: "dist",
    emptyOutDir: false,
    assetsDir: "assets",
    manifest: true,
    modulePreload: false,
    target: "es2022",
    cssTarget: ["chrome123", "edge123", "firefox120", "safari17.5"],
    rolldownOptions: {
      input: CLIENT_ENTRIES,
    },
  },
});
