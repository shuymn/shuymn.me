import type { Locale } from "../core/content/types.ts";
import { AUTHOR } from "../core/site/config.ts";
import { copy } from "../core/site/copy.ts";
import { feedPath } from "../core/site/rss.ts";
import { homePath, sectionPath } from "../core/site/routes.ts";
import { ThemeIcons } from "./icons.tsx";

export const AVATAR_SRC = "/avatar.png";

export function Avatar(props: { readonly size: number }) {
  return <img class="avatar" src={AVATAR_SRC} width={props.size} height={props.size} alt="" />;
}

export function SiteHeader(props: { readonly locale: Locale; readonly path: string }) {
  const text = copy[props.locale];
  const items = [
    { label: "Writing", href: sectionPath(props.locale, "writing") },
    { label: "Archive", href: sectionPath(props.locale, "archive") },
  ];
  return (
    <header class="site-header">
      <div class="signal-bar" aria-hidden="true" />
      <div class="container header-inner">
        <a class="brand" href={homePath(props.locale)}>
          <Avatar size={20} />
          <span>shuymn.me</span>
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
        <span>© {AUTHOR.name}</span>
        <div class="footer-links">
          <a href={feedPath(props.locale)}>RSS</a>
          <a href="/llms.txt">llms.txt</a>
        </div>
      </div>
    </footer>
  );
}

export function PersonalLinks() {
  return (
    <ul class="link-row">
      <li>
        <a href={AUTHOR.links.github} rel="me">
          GitHub
        </a>
      </li>
      <li>
        <a href={AUTHOR.links.x} rel="me">
          X
        </a>
      </li>
      <li>
        <a href={AUTHOR.links.email}>Email</a>
      </li>
    </ul>
  );
}
