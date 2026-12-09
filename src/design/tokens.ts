export type ColorPair = { readonly light: string; readonly dark: string };

export const colors = {
  "bg-page": { light: "#FBFCFC", dark: "#071012" },
  "bg-subtle": { light: "#EFF5F4", dark: "#0D1B1E" },
  "bg-code": { light: "#ECF3F2", dark: "#0A1518" },
  "border-subtle": { light: "#D6E3E0", dark: "#1A2F33" },
  "border-strong": { light: "#758F8A", dark: "#527370" },
  "text-primary": { light: "#0B1716", dark: "#E6F2F0" },
  "text-body": { light: "#263B38", dark: "#C6D9D6" },
  "text-secondary": { light: "#3B524E", dark: "#8EABA7" },
  "text-muted": { light: "#55706B", dark: "#73918D" },
  accent: { light: "#087560", dark: "#3FD0BA" },
  "accent-hover": { light: "#065C4B", dark: "#7FE6D6" },
  "focus-ring": { light: "#087560", dark: "#64EBD8" },
  backdrop: { light: "#0B171659", dark: "#000000A6" },
} as const satisfies Record<string, ColorPair>;

export type ColorToken = keyof typeof colors;

export const backgroundTokens = ["bg-page", "bg-subtle", "bg-code"] as const satisfies readonly ColorToken[];
export const textTokens = [
  "text-primary",
  "text-body",
  "text-secondary",
  "text-muted",
  "accent",
  "accent-hover",
] as const satisfies readonly ColorToken[];
export const nonTextTokens = ["border-strong", "focus-ring"] as const satisfies readonly ColorToken[];

export const signal = {
  deep: "#063B59",
  forest: "#0A5C4B",
  emerald: "#00A87E",
  mint: "#64EBD8",
  ice: "#B4FBF4",
} as const;

export const signalBarStops = [
  { color: signal.deep, from: 0, to: 0.1527777777777778 },
  { color: signal.forest, from: 0.1527777777777778, to: 0.3680555555555556 },
  { color: signal.emerald, from: 0.3680555555555556, to: 0.6319444444444444 },
  { color: signal.mint, from: 0.6319444444444444, to: 0.7777777777777778 },
  { color: signal.ice, from: 0.7777777777777778, to: 0.8611111111111112 },
  { color: signal.forest, from: 0.8611111111111112, to: 1 },
] as const;

export const ogBottomLine = [
  { color: signal.deep, width: 460 },
  { color: signal.forest, width: 290 },
  { color: signal.emerald, width: 220 },
  { color: signal.mint, width: 90 },
  { color: colors["bg-subtle"].dark, width: 140 },
] as const;

export const fontSize = {
  xs: 12,
  sm: 13,
  md: 14,
  base: 16,
  lg: 20,
  xl: 24,
  "2xl": 28,
  "3xl": 32,
} as const;

export const lineHeight = {
  tight: 1.35,
  snug: 1.5,
  code: 1.7,
  body: 1.85,
} as const;

export const fontWeight = {
  normal: 400,
  medium: 500,
  semibold: 600,
  bold: 700,
} as const;

export const trackingLabel = 1.2;

export const space = {
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  14: 56,
  20: 80,
} as const;

export const layout = {
  content: 720,
  gutter: 20,
  dateColumn: 80,
  signalBarHeight: 3,
} as const;

export const radius = {
  sm: 4,
  md: 6,
} as const;

export const avatar = {
  sm: 20,
  md: 36,
  lg: 56,
} as const;

export const rootFontSize = 16;

export const fontStack = {
  sans: 'system-ui, -apple-system, "Segoe UI", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", "Yu Gothic UI", Meiryo, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace',
} as const;

export const og = {
  width: 1200,
  height: 630,
  topBarHeight: 8,
  bottomLineHeight: 6,
  padding: { top: 48, right: 84, bottom: 56, left: 84 },
  titleBoxWidth: 1032,
  titleMaxLines: 3,
  titleSizes: [72, 64, 56, 48, 40],
  titleLineHeight: lineHeight.tight,
  centerGap: 20,
  footerPaddingTop: 32,
  avatarSize: 72,
  avatarRadius: 10,
  authorGap: 20,
  metaSize: 34,
  metaLineHeight: lineHeight.snug,
} as const;
