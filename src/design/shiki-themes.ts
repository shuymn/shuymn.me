import { colors } from "./tokens.ts";

export type Mode = "light" | "dark";

export type ShikiThemeSetting = { scope?: string[]; settings: { foreground: string } };

export type ShikiTheme = {
  name: string;
  type: Mode;
  fg: string;
  bg: string;
  colors: Record<string, string>;
  settings: ShikiThemeSetting[];
};

const scopes = {
  comment: ["comment", "punctuation.definition.comment"],
  keyword: ["keyword", "storage", "keyword.control", "keyword.operator.logical", "support.function.builtin"],
  string: ["string", "string.quoted", "punctuation.definition.string", "markup.inline.raw"],
  constant: ["constant", "constant.numeric", "constant.language", "variable.other.constant", "support.constant"],
  entity: ["entity.name.function", "support.function", "entity.name.type", "entity.name.tag", "meta.function-call"],
  variable: ["variable", "variable.parameter", "variable.other", "punctuation.definition.variable"],
} as const;

function buildTheme(mode: Mode): ShikiTheme {
  const c = (token: keyof typeof colors): string => colors[token][mode];
  const rule = (scope: readonly string[], token: keyof typeof colors): ShikiThemeSetting => ({
    scope: [...scope],
    settings: { foreground: c(token) },
  });
  return {
    name: `shuymn-${mode}`,
    type: mode,
    fg: c("text-primary"),
    bg: c("bg-code"),
    colors: { "editor.background": c("bg-code"), "editor.foreground": c("text-primary") },
    settings: [
      { settings: { foreground: c("text-primary") } },
      rule(scopes.comment, "text-muted"),
      rule(scopes.keyword, "accent"),
      rule(scopes.string, "accent-hover"),
      rule(scopes.constant, "text-secondary"),
      rule(scopes.entity, "text-primary"),
      rule(scopes.variable, "text-secondary"),
    ],
  };
}

export const shikiThemes = { light: buildTheme("light"), dark: buildTheme("dark") } as const;

export function themeForegrounds(theme: ShikiTheme): readonly string[] {
  return [...new Set([theme.colors["editor.foreground"] ?? "", ...theme.settings.map((s) => s.settings.foreground)])];
}
