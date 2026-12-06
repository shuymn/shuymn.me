import { copy } from "../core/site/copy.ts";
import type { ListPage } from "../core/site/model.ts";
import { PostList } from "./PostList.tsx";

export function List(props: { readonly page: ListPage }) {
  const { page } = props;
  const count =
    page.section === "archive" && page.range
      ? `${page.range.from}–${page.range.to} · ${page.range.count}`
      : copy[page.locale].postCount(page.count);
  return (
    <div class={`list list-${page.section}`}>
      <header class="page-header">
        <h1>{page.heading}</h1>
        <p class="page-count">{count}</p>
      </header>
      {page.groups.map((group) => (
        <section class="year-group" aria-labelledby={`year-${group.year}`}>
          <h2 class="year-label" id={`year-${group.year}`}>
            {group.year}
          </h2>
          <PostList posts={group.posts} dateStyle="monthDay" />
        </section>
      ))}
    </div>
  );
}
