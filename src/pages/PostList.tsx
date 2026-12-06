import { displayDate, displayMonthDay } from "../core/site/dates.ts";
import type { PostView } from "../core/site/model.ts";

export function PostList(props: { readonly posts: readonly PostView[]; readonly dateStyle: "full" | "monthDay" }) {
  return (
    <ol class="post-list">
      {props.posts.map((view) => (
        <li class="post-row">
          <time datetime={view.post.publishedOn}>
            {props.dateStyle === "full" ? displayDate(view.post.publishedOn) : displayMonthDay(view.post.publishedOn)}
          </time>
          <a href={view.path}>{view.post.title}</a>
        </li>
      ))}
    </ol>
  );
}
