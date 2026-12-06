import { copy } from "../core/site/copy.ts";
import type { ListPage, YearGroup, YearRange } from "../core/site/model.ts";
import { EN_ARCHIVE_ID } from "../core/site/routes.ts";
import { PostList } from "./PostList.tsx";

const rangeText = (range: YearRange) => `${range.from}–${range.to} · ${range.count}`;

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
  const count =
    page.section === "archive" && page.range ? rangeText(page.range) : copy[page.locale].postCount(page.count);
  return (
    <div class={`list list-${page.section}`}>
      <header class="page-header">
        <h1>{page.heading}</h1>
        <p class="page-count">{count}</p>
      </header>
      <YearGroups groups={page.groups} idPrefix="year-" nested={false} />
      {page.archive ? (
        <section class="list-archive archive-section" id={EN_ARCHIVE_ID} aria-labelledby={`${EN_ARCHIVE_ID}-heading`}>
          <header class="page-header">
            <h2 id={`${EN_ARCHIVE_ID}-heading`}>Archive</h2>
            <p class="page-count">{rangeText(page.archive.range)}</p>
          </header>
          <YearGroups groups={page.archive.groups} idPrefix={`${EN_ARCHIVE_ID}-year-`} nested />
        </section>
      ) : null}
    </div>
  );
}
