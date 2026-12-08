import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  defineConfig,
  isRunnableDevEnvironment,
  type Logger,
  type Plugin,
  type UserConfig,
  type ViteDevServer,
} from "vite";
import type { ContentSnapshot } from "../src/core/content/types.ts";
import type { OgCache } from "../src/core/site/model.ts";
import { tokensCss } from "../src/design/css.ts";
import type { renderSite as RenderSite } from "../src/render.ts";
import { loadSiteInputs } from "./site-inputs.ts";

export const CLIENT_ENTRIES = { main: "src/client/main.ts", site: "src/design/site.css" } as const;
const defaultRepoRoot = fileURLToPath(new URL("..", import.meta.url));
const STYLESHEET_ID = /\/src\/design\/site\.css$/;
const VITE_INTERNAL = /^\/(?:@|src\/|node_modules\/)/;

const contentTypes: Record<string, string> = {
  html: "text/html; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  png: "image/png",
  webp: "image/webp",
};

export type HtmlTransformContext = {
  readonly pathname: string;
  readonly file: string;
  readonly status: number;
  readonly req: IncomingMessage;
  readonly res: ServerResponse;
  readonly snapshot: ContentSnapshot;
  readonly rawPosts: ReadonlyMap<string, string>;
};

export type SiteConfigOptions = {
  readonly repoRoot?: string;
  readonly postsDir?: string;
  readonly prePlugins?: readonly Plugin[];
  readonly transformHtml?: (html: string, context: HtmlTransformContext) => string | Promise<string>;
  readonly onRenderError?: (error: unknown, req: IncomingMessage, res: ServerResponse) => boolean | Promise<boolean>;
  readonly includeViteClient?: boolean;
  readonly server?: UserConfig["server"];
  readonly customLogger?: Logger;
  readonly clearScreen?: boolean;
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
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  const path = decoded.replace(/^\/+/, "");
  for (const candidate of [path, path === "" ? "index.html" : `${path}.html`]) {
    const body = files.get(candidate);
    if (body !== undefined) return { file: candidate, body };
  }
  return undefined;
}

async function renderDevSite(
  server: ViteDevServer,
  ogCache: OgCache,
  options: { readonly repoRoot: string; readonly postsDir: string; readonly includeViteClient: boolean },
) {
  const environment = server.environments["ssr"];
  if (!environment || !isRunnableDevEnvironment(environment)) throw new Error("SSR environment is not runnable");
  const { renderSite } = await environment.runner.import<{ renderSite: typeof RenderSite }>("/src/render.ts");
  const inputs = await loadSiteInputs({ repoRoot: options.repoRoot, postsDir: options.postsDir });
  const scripts = options.includeViteClient
    ? ["/@vite/client", `/${CLIENT_ENTRIES.main}`]
    : [`/${CLIENT_ENTRIES.main}`];
  const files = await renderSite({
    ...inputs,
    ogCache,
    assets: { scripts, styles: [`/${CLIENT_ENTRIES.site}?direct`] },
  });
  return { files, snapshot: inputs.snapshot, rawPosts: inputs.rawPosts };
}

function send(res: ServerResponse, status: number, file: string, body: string | Uint8Array): void {
  res.statusCode = status;
  res.setHeader("Content-Type", contentTypes[file.split(".").pop() ?? ""] ?? "application/octet-stream");
  res.end(body);
}

function devSite(options: {
  readonly repoRoot: string;
  readonly postsDir: string;
  readonly includeViteClient: boolean;
  readonly transformHtml?: SiteConfigOptions["transformHtml"];
  readonly onRenderError?: SiteConfigOptions["onRenderError"];
}): Plugin {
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
        const pathname = new URL(url, "http://localhost").pathname;
        renderDevSite(server, ogCache, options)
          .then(async ({ files, snapshot, rawPosts }) => {
            const found = lookup(files, pathname);
            if (!found) {
              next();
              return;
            }
            const body =
              options.transformHtml &&
              req.method === "GET" &&
              found.file.endsWith(".html") &&
              typeof found.body === "string"
                ? await options.transformHtml(found.body, {
                    pathname,
                    file: found.file,
                    status: 200,
                    req,
                    res,
                    snapshot,
                    rawPosts,
                  })
                : found.body;
            send(res, 200, found.file, body);
          })
          .catch(async (error: unknown) => {
            if (options.onRenderError && (await options.onRenderError(error, req, res))) return;
            next(error);
          });
      });
      return () => {
        server.middlewares.use((req, res, next) => {
          const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
          renderDevSite(server, ogCache, options)
            .then(async ({ files, snapshot, rawPosts }) => {
              const raw = files.get("404.html") ?? "";
              const body =
                options.transformHtml && req.method === "GET" && typeof raw === "string"
                  ? await options.transformHtml(raw, {
                      pathname,
                      file: "404.html",
                      status: 404,
                      req,
                      res,
                      snapshot,
                      rawPosts,
                    })
                  : raw;
              send(res, 404, "404.html", body);
            })
            .catch(async (error: unknown) => {
              if (options.onRenderError && (await options.onRenderError(error, req, res))) return;
              next(error);
            });
        });
      };
    },
  };
}

export function createSiteConfig(options?: SiteConfigOptions): UserConfig {
  const repoRoot = options?.repoRoot ?? defaultRepoRoot;
  const postsDir = options?.postsDir ?? join(repoRoot, "posts");
  const includeViteClient = options?.includeViteClient ?? true;
  return defineConfig({
    appType: "custom",
    publicDir: "public",
    ...(options?.repoRoot !== undefined ? { root: repoRoot } : {}),
    ...(options?.server !== undefined ? { server: options.server } : {}),
    ...(options?.customLogger !== undefined ? { customLogger: options.customLogger } : {}),
    ...(options?.clearScreen !== undefined ? { clearScreen: options.clearScreen } : {}),
    plugins: [
      ...(options?.prePlugins ?? []),
      designTokens(),
      devSite({
        repoRoot,
        postsDir,
        includeViteClient,
        ...(options?.transformHtml !== undefined ? { transformHtml: options.transformHtml } : {}),
        ...(options?.onRenderError !== undefined ? { onRenderError: options.onRenderError } : {}),
      }),
    ],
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
}
