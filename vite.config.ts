import type { ServerResponse } from "node:http";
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
  webp: "image/webp",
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

async function renderDevSite(server: ViteDevServer, ogCache: OgCache) {
  const environment = server.environments["ssr"];
  if (!environment || !isRunnableDevEnvironment(environment)) throw new Error("SSR environment is not runnable");
  const { renderSite } = await environment.runner.import<{ renderSite: typeof RenderSite }>("/src/render.ts");
  const inputs = await loadSiteInputs({ repoRoot, postsDir: `${repoRoot}posts` });
  return renderSite({
    ...inputs,
    ogCache,
    assets: { scripts: ["/@vite/client", `/${CLIENT_ENTRIES.main}`], styles: [`/${CLIENT_ENTRIES.site}?direct`] },
  });
}

function send(res: ServerResponse, status: number, file: string, body: string | Uint8Array): void {
  res.statusCode = status;
  res.setHeader("Content-Type", contentTypes[file.split(".").pop() ?? ""] ?? "application/octet-stream");
  res.end(body);
}

const VITE_INTERNAL = /^\/(?:@|src\/|node_modules\/)/;

function devSite(): Plugin {
  const ogCache: OgCache = new Map();
  return {
    name: "shuymn:dev-site",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "/";
        if (VITE_INTERNAL.test(url)) {
          next();
          return;
        }
        renderDevSite(server, ogCache)
          .then((files) => {
            const found = lookup(files, new URL(url, "http://localhost").pathname);
            if (found) send(res, 200, found.file, found.body);
            else next();
          })
          .catch(next);
      });
      return () => {
        server.middlewares.use((_req, res, next) => {
          renderDevSite(server, ogCache)
            .then((files) => send(res, 404, "404.html", files.get("404.html") ?? ""))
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
