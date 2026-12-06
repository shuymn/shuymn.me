import { AUTHOR } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import type { HomePage } from "../core/site/model.ts";
import { sectionPath } from "../core/site/routes.ts";
import { Avatar, PersonalLinks } from "./Chrome.tsx";
import { PostList } from "./PostList.tsx";

export function Home(props: { readonly page: HomePage; readonly avatar: string }) {
  const { page } = props;
  const text = copy[page.locale];
  const sections = [
    { section: "articles", heading: "Articles", more: text.allArticles, posts: page.latestArticles },
    { section: "notes", heading: "Notes", more: text.allNotes, posts: page.latestNotes },
  ] as const;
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
      <div class="home-lists">
        {sections.map(({ section, heading, more, posts }) => {
          const id = `home-${section}-label`;
          return (
            <section class="home-section" aria-labelledby={id}>
              <div class="section-header">
                <h2 class="section-heading" id={id} lang="en">
                  {heading}
                </h2>
                <a class="section-more-link" href={sectionPath(page.locale, section)} lang="en">
                  {more}
                </a>
              </div>
              <PostList posts={posts} dateStyle="full" />
            </section>
          );
        })}
      </div>
    </>
  );
}
