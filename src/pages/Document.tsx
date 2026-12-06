import { DOCUMENT_IDS } from "../core/markdown/render.ts";
import { copy } from "../core/site/copy.ts";
import { localeMeta } from "../core/site/config.ts";
import type { Page } from "../core/site/model.ts";
import { Article } from "./Article.tsx";
import type { ClientAssets } from "./assets.ts";
import { SiteFooter, SiteHeader } from "./Chrome.tsx";
import { Head } from "./Head.tsx";
import { Home } from "./Home.tsx";
import { List } from "./List.tsx";
import { NotFound } from "./NotFound.tsx";

function Content(props: { readonly page: Page }) {
  const { page } = props;
  if (page.kind === "home") return <Home page={page} />;
  if (page.kind === "list") return <List page={page} />;
  if (page.kind === "post") return <Article page={page} />;
  return <NotFound page={page} />;
}

export function Document(props: { readonly page: Page; readonly assets: ClientAssets }) {
  const { page } = props;
  return (
    <html lang={localeMeta[page.locale].htmlLang}>
      <Head page={page} assets={props.assets} />
      <body>
        <a class="skip-link" href={`#${DOCUMENT_IDS.main}`}>
          {copy[page.locale].skipLink}
        </a>
        <SiteHeader locale={page.locale} path={page.path} />
        <main id={DOCUMENT_IDS.main} class={page.kind === "post" ? "container article-main" : "container"}>
          <Content page={page} />
        </main>
        <SiteFooter locale={page.locale} />
      </body>
    </html>
  );
}
