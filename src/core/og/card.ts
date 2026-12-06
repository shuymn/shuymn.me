import { createHash } from "node:crypto";
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { colors, og, ogBottomLine, signalBarStops } from "../../design/tokens.ts";
import type { Locale } from "../content/types.ts";
import { parseFont } from "./font.ts";
import { assertGlyphs } from "./glyphs.ts";
import { layoutTitle } from "./wrap.ts";

export type OgCard =
  | { readonly kind: "default"; readonly title: string }
  | {
      readonly kind: "post";
      readonly locale: Locale;
      readonly slug: string;
      readonly title: string;
      readonly date: string;
      readonly sourcePath: string;
    };

export type OgAssets = {
  readonly fonts: { readonly title: Uint8Array; readonly brand: Uint8Array; readonly date: Uint8Array };
  readonly avatarPng: Uint8Array;
};

export type OgImage = {
  readonly path: string;
  readonly png: Uint8Array;
  readonly hash8: string;
  readonly fontSize: number;
  readonly lines: readonly string[];
};

export const BRAND_TEXT = "shuymn.me";
const FAMILY = { title: "Noto Sans JP", mono: "JetBrains Mono" } as const;

type Node = { type: string; props: Record<string, unknown> & { style?: Record<string, unknown>; children?: unknown } };

const div = (style: Record<string, unknown>, children?: unknown): Node => ({
  type: "div",
  props: { style: { display: "flex", ...style }, children },
});

function bar(height: number, segments: readonly { color: string; width: number }[]): Node {
  return div(
    { height, width: og.width, flexShrink: 0 },
    segments.map((s) => div({ width: s.width, height, backgroundColor: s.color })),
  );
}

const dark = (token: keyof typeof colors): string => colors[token].dark;

function cardTree(card: OgCard, layout: { fontSize: number; lines: readonly string[] }, avatar: string): Node {
  const topSegments = signalBarStops.map((s) => ({ color: s.color, width: (s.to - s.from) * og.width }));
  const meta = { fontSize: og.metaSize, lineHeight: og.metaLineHeight, fontFamily: FAMILY.mono };
  return div(
    {
      width: og.width,
      height: og.height,
      flexDirection: "column",
      backgroundColor: dark("bg-page"),
    },
    [
      bar(og.topBarHeight, topSegments),
      div(
        {
          flexDirection: "column",
          flexGrow: 1,
          paddingTop: og.padding.top,
          paddingRight: og.padding.right,
          paddingBottom: og.padding.bottom,
          paddingLeft: og.padding.left,
        },
        [
          div({ flexDirection: "column", flexGrow: 1, justifyContent: "center", gap: og.centerGap }, [
            div(
              {
                flexDirection: "column",
                width: og.titleBoxWidth,
                fontFamily: FAMILY.title,
                fontWeight: 700,
                fontSize: layout.fontSize,
                lineHeight: og.titleLineHeight,
                color: dark("text-primary"),
              },
              layout.lines.map((line) => div({ whiteSpace: "nowrap" }, line)),
            ),
          ]),
          div(
            {
              justifyContent: "space-between",
              alignItems: "center",
              paddingTop: og.footerPaddingTop,
              borderTop: `1px solid ${dark("border-subtle")}`,
            },
            [
              div({ alignItems: "center", gap: og.authorGap }, [
                {
                  type: "img",
                  props: {
                    src: avatar,
                    width: og.avatarSize,
                    height: og.avatarSize,
                    style: { borderRadius: og.avatarRadius, border: `1px solid ${dark("border-subtle")}` },
                  },
                },
                div({ ...meta, fontWeight: 700, color: dark("text-primary") }, BRAND_TEXT),
              ]),
              card.kind === "post"
                ? div({ ...meta, fontWeight: 400, color: dark("text-secondary") }, card.date)
                : div({}),
            ],
          ),
        ],
      ),
      bar(og.bottomLineHeight, ogBottomLine),
      div({
        position: "absolute",
        top: 0,
        left: 0,
        width: og.width,
        height: og.height,
        boxSizing: "border-box",
        border: `1px solid ${dark("border-subtle")}`,
      }),
    ],
  );
}

export async function renderOgCard(card: OgCard, assets: OgAssets): Promise<OgImage> {
  const titleFace = parseFont(assets.fonts.title);
  const sourcePath = card.kind === "post" ? card.sourcePath : "default OGP card";
  assertGlyphs(
    [
      { text: card.title, face: titleFace, faceName: "Noto Sans JP Bold" },
      { text: BRAND_TEXT, face: parseFont(assets.fonts.brand), faceName: "JetBrains Mono Bold" },
      ...(card.kind === "post"
        ? [{ text: card.date, face: parseFont(assets.fonts.date), faceName: "JetBrains Mono Regular" }]
        : []),
    ],
    sourcePath,
  );
  const layout = (() => {
    try {
      return layoutTitle(card.title, titleFace);
    } catch (error) {
      throw new Error(`${sourcePath}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
    }
  })();
  const avatar = `data:image/png;base64,${Buffer.from(assets.avatarPng).toString("base64")}`;
  const svg = await satori(cardTree(card, layout, avatar), {
    width: og.width,
    height: og.height,
    fonts: [
      { name: FAMILY.title, data: Buffer.from(assets.fonts.title), weight: 700, style: "normal" },
      { name: FAMILY.mono, data: Buffer.from(assets.fonts.brand), weight: 700, style: "normal" },
      { name: FAMILY.mono, data: Buffer.from(assets.fonts.date), weight: 400, style: "normal" },
    ],
  });
  const png = new Uint8Array(
    new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: "original" } }).render().asPng(),
  );
  const hash8 = createHash("sha256").update(png).digest("hex").slice(0, 8);
  const path = card.kind === "post" ? `/og/${card.locale}/${card.slug}-${hash8}.png` : `/og/default-${hash8}.png`;
  return { path, png, hash8, fontSize: layout.fontSize, lines: layout.lines };
}
