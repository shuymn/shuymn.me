import { copy } from "../core/site/copy.ts";
import type { ListPage, YearGroup } from "../core/site/model.ts";
import { EN_NOTES_ID } from "../core/site/routes.ts";
import { PostList } from "./PostList.tsx";

function YearGroups(props: {
  readonly groups: readonly YearGroup[];
  readonly idPrefix: string;
  readonly nested: boolean;
}) {
  return props.groups.map((group) => {
    const id = `${props.idPrefix}${group.year}`;
    const label = props.nested ? (
      <h3 class="year-label" id={id}>
        {group.year}
      </h3>
    ) : (
      <h2 class="year-label" id={id}>
        {group.year}
      </h2>
    );
    return (
      <section class="year-group" aria-labelledby={id}>
        {label}
        <PostList posts={group.posts} dateStyle="monthDay" />
      </section>
    );
  });
}

export function List(props: { readonly page: ListPage }) {
  const { page } = props;
  const { postCount } = copy[page.locale];
  return (
    <div class={`list list-${page.section}`}>
      <header class="page-header">
        <h1>{page.heading}</h1>
        <p class="page-count">{postCount(page.count)}</p>
      </header>
      <YearGroups groups={page.groups} idPrefix="year-" nested={false} />
      {page.notes ? (
        <section class="list notes-section" id={EN_NOTES_ID} aria-labelledby={`${EN_NOTES_ID}-heading`}>
          <header class="page-header">
            <h2 id={`${EN_NOTES_ID}-heading`}>Notes</h2>
            <p class="page-count">{postCount(page.notes.count)}</p>
          </header>
          <YearGroups groups={page.notes.groups} idPrefix={`${EN_NOTES_ID}-year-`} nested />
        </section>
      ) : null}
    </div>
  );
}
