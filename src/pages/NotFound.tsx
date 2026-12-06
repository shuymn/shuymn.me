import { copy } from "../core/site/copy.ts";
import type { NotFoundPage } from "../core/site/model.ts";
import { homePath } from "../core/site/routes.ts";

export function NotFound(props: { readonly page: NotFoundPage }) {
  const text = copy[props.page.locale];
  return (
    <section class="not-found" aria-labelledby="not-found-title">
      <h1 id="not-found-title">404</h1>
      <p>{text.notFoundTitle}</p>
      <p>{text.notFoundMessage}</p>
      <p>
        <a href={homePath(props.page.locale)}>{text.notFoundHome}</a>
      </p>
    </section>
  );
}
