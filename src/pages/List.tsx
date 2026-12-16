import { copy } from "../core/site/copy.ts";
import type { ListPage } from "../core/site/model.ts";
import { PostList } from "./PostList.tsx";

export function List(props: { readonly page: ListPage }) {
  const { page } = props;
  const { postCount } = copy[page.locale];
  return (
    <div class="list">
      <header class="page-header">
        <h1>{page.heading}</h1>
        <p class="page-count">{postCount(page.count)}</p>
      </header>
      {page.groups.map((group) => {
        const id = `year-${group.year}`;
        return (
          <section class="year-group" aria-labelledby={id}>
            <h2 class="year-label" id={id}>
              {group.year}
            </h2>
            <PostList posts={group.posts} dateStyle="monthDay" />
          </section>
        );
      })}
    </div>
  );
}
