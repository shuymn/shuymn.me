import type { Root } from "hast";
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import bash from "shiki/langs/bash.mjs";
import toml from "shiki/langs/toml.mjs";
import { shikiThemes } from "../../design/shiki-themes.ts";

export const PLAIN_TEXT_LANGUAGE = "text";

let highlighter: Promise<HighlighterCore> | undefined;

function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= createHighlighterCore({
    themes: [shikiThemes.light, shikiThemes.dark],
    langs: [bash, toml],
    engine: createJavaScriptRegexEngine(),
  });
  return highlighter;
}

export async function highlightToHast(code: string, language: string | undefined): Promise<Root> {
  const shiki = await getHighlighter();
  const lang = language !== undefined && shiki.getLoadedLanguages().includes(language) ? language : PLAIN_TEXT_LANGUAGE;
  return shiki.codeToHast(code, {
    lang,
    themes: { light: shikiThemes.light.name, dark: shikiThemes.dark.name },
    defaultColor: false,
  });
}
