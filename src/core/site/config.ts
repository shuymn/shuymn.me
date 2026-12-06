import type { Locale } from "../content/types.ts";

export const SITE_URL = "https://shuymn.me";
export const SITE_NAME = "shuymn.me";
export const SITE_TIME_ZONE_OFFSET = "+09:00";
export const REPOSITORY_URL = "https://github.com/shuymn/shuymn.me";
export const REPOSITORY_BRANCH = "main";

export const AUTHOR = {
  name: "shuymn",
  twitter: "@shuymn",
  links: {
    github: "https://github.com/shuymn",
    x: "https://x.com/shuymn",
    email: "mailto:mail@shuymn.me",
  },
} as const;

export const OG_IMAGE = { width: 1200, height: 630 } as const;

export const localeMeta = {
  ja: { htmlLang: "ja", ogLocale: "ja_JP", prefix: "" },
  en: { htmlLang: "en", ogLocale: "en_US", prefix: "/en" },
} as const satisfies Record<Locale, { htmlLang: string; ogLocale: string; prefix: string }>;

export function absoluteUrl(path: string): string {
  return new URL(path, SITE_URL).href;
}
