import { DOCUMENT_IDS } from "../core/markdown/render.ts";
import { copy } from "../core/site/copy.ts";
import { localeMeta } from "../core/site/config.ts";
import type { Page } from "../core/site/model.ts";
import { Article } from "./Article.tsx";
import type { PageAssets } from "./assets.ts";
import { SiteFooter, SiteHeader } from "./Chrome.tsx";
import { Head } from "./Head.tsx";
import { Home } from "./Home.tsx";
import { List } from "./List.tsx";
import { NotFound } from "./NotFound.tsx";

function Content(props: { readonly page: Page; readonly avatar: string }) {
  const { page } = props;
  if (page.kind === "home") return <Home page={page} avatar={props.avatar} />;
  if (page.kind === "list") return <List page={page} />;
  if (page.kind === "post") return <Article page={page} avatar={props.avatar} />;
  return <NotFound page={page} />;
}

export function Document(props: { readonly page: Page; readonly assets: PageAssets }) {
  const { page, assets } = props;
  return (
    <html lang={localeMeta[page.locale].htmlLang}>
      <Head page={page} assets={assets} />
      <body>
        <a class="skip-link" href={`#${DOCUMENT_IDS.main}`}>
          {copy[page.locale].skipLink}
        </a>
        <SiteHeader locale={page.locale} path={page.path} avatar={assets.avatar} />
        <main id={DOCUMENT_IDS.main} class={page.kind === "post" ? "container article-main" : "container"}>
          <Content page={page} avatar={assets.avatar} />
        </main>
        <SiteFooter locale={page.locale} />
      </body>
    </html>
  );
}
