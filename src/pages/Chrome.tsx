import type { Locale } from "../core/content/types.ts";
import { AUTHOR, CONTENT_LICENSE, SITE_NAME } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import { feedPath } from "../core/site/rss.ts";
import { homePath, sectionPath } from "../core/site/routes.ts";
import { EmailIcon, GitHubIcon, KopjeIcon, ThemeIcons, XIcon } from "./icons.tsx";

export function Avatar(props: { readonly src: string; readonly size: number }) {
  return <img class="avatar" src={props.src} width={props.size} height={props.size} alt="" />;
}

export function SiteHeader(props: { readonly locale: Locale; readonly path: string; readonly avatar: string }) {
  const text = copy[props.locale];
  const items = [
    { label: "Articles", href: sectionPath(props.locale, "articles") },
    { label: "Notes", href: sectionPath(props.locale, "notes") },
  ];
  return (
    <header class="site-header">
      <div class="signal-bar" aria-hidden="true" />
      <div class="container header-inner">
        <a class="brand" href={homePath(props.locale)}>
          <Avatar src={props.avatar} size={20} />
          <span>{SITE_NAME}</span>
        </a>
        <nav aria-label={text.navLabel}>
          <ul class="nav-list">
            {items.map((item) => (
              <li>
                <a href={item.href} aria-current={item.href === props.path ? "page" : undefined}>
                  {item.label}
                </a>
              </li>
            ))}
            <li>
              <button
                type="button"
                class="theme-toggle"
                hidden
                aria-label={text.themeLabel.system}
                data-label-system={text.themeLabel.system}
                data-label-light={text.themeLabel.light}
                data-label-dark={text.themeLabel.dark}
              >
                <ThemeIcons />
              </button>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter(props: { readonly locale: Locale }) {
  return (
    <footer class="site-footer">
      <div class="container footer-inner">
        <span class="footer-meta" lang="en">
          <span class="copyright-symbol">©</span> <span class="footer-name">{AUTHOR.name}</span>{" "}
          <span aria-hidden="true">·</span>{" "}
          <a class="footer-license" href={CONTENT_LICENSE.url} rel="license">
            {CONTENT_LICENSE.name}
          </a>
        </span>
        <div class="footer-links">
          <a href={feedPath(props.locale)}>RSS</a>
          <a href="/llms.txt">llms.txt</a>
        </div>
      </div>
    </footer>
  );
}

export function PersonalLinks() {
  const links = [
    { label: "GitHub", href: AUTHOR.links.github, rel: "me", Icon: GitHubIcon },
    { label: "Kopje", href: AUTHOR.links.kopje, rel: "me", Icon: KopjeIcon },
    { label: "X", href: AUTHOR.links.x, rel: "me", Icon: XIcon },
    { label: "Email", href: AUTHOR.links.email, Icon: EmailIcon },
  ];
  return (
    <ul class="icon-links">
      {links.map(({ label, href, rel, Icon }) => (
        <li>
          <a class="icon-link" href={href} rel={rel} aria-label={label} title={label}>
            <Icon />
          </a>
        </li>
      ))}
    </ul>
  );
}
