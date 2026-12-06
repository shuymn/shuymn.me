import { AUTHOR } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import type { HomePage } from "../core/site/model.ts";
import { sectionPath } from "../core/site/routes.ts";
import { Avatar, PersonalLinks } from "./Chrome.tsx";
import { PostList } from "./PostList.tsx";

export function Home(props: { readonly page: HomePage }) {
  const { page } = props;
  const text = copy[page.locale];
  return (
    <>
      <section class="intro" aria-labelledby="intro-name">
        <div class="intro-identity">
          <Avatar size={56} />
          <h1 id="intro-name">{AUTHOR.name}</h1>
        </div>
        <p class="intro-bio">
          {text.bio[0]}
          <br />
          {text.bio[1]}
        </p>
        <PersonalLinks />
      </section>
      <section class="home-writing" aria-labelledby="home-writing-label">
        <div class="section-header">
          <h2 class="section-label" id="home-writing-label">
            Writing
          </h2>
          <a href={sectionPath(page.locale, "writing")}>{text.allWriting}</a>
        </div>
        <PostList posts={page.latest} dateStyle="full" />
      </section>
      {page.archive ? (
        <section class="archive-teaser" aria-labelledby="archive-teaser-label">
          <h2 id="archive-teaser-label" lang="en">
            Archive
          </h2>
          <a
            href={sectionPath(page.locale, "archive")}
            aria-label={`${text.archiveTeaserLabel} ${page.archive.from}–${page.archive.to} · ${page.archive.count}`}
          >
            {`${page.archive.from}–${page.archive.to} · ${page.archive.count} →`}
          </a>
        </section>
      ) : null}
    </>
  );
}
