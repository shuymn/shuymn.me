import { AUTHOR } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import type { HomePage } from "../core/site/model.ts";
import { postsPath } from "../core/site/routes.ts";
import { Avatar, PersonalLinks } from "./Chrome.tsx";
import { PostList } from "./PostList.tsx";

export function Home(props: { readonly page: HomePage; readonly avatar: string }) {
  const { page } = props;
  const text = copy[page.locale];
  return (
    <>
      <section class="intro" aria-labelledby="intro-name">
        <div class="intro-identity">
          <Avatar src={props.avatar} size={56} />
          <h1 id="intro-name">{AUTHOR.name}</h1>
        </div>
        <p class="intro-bio">
          {text.bio[0]}
          <br />
          {text.bio[1]}
        </p>
        <PersonalLinks />
      </section>
      <section class="home-section" aria-labelledby="home-posts-label">
        <div class="section-header">
          <h2 class="section-heading" id="home-posts-label" lang="en">
            Posts
          </h2>
          <a class="section-more-link" href={postsPath(page.locale)} lang="en">
            {text.allPosts}
          </a>
        </div>
        <PostList posts={page.latestPosts} dateStyle="full" />
      </section>
    </>
  );
}
