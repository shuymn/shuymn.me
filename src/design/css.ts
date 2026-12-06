import {
  colors,
  fontSize,
  fontStack,
  layout,
  lineHeight,
  radius,
  rootFontSize,
  signalBarStops,
  space,
  trackingLabel,
} from "./tokens.ts";

export const rem = (px: number): string => `${px / rootFontSize}rem`;

function signalGradient(): string {
  const stops = signalBarStops.flatMap((s) => [
    `${s.color} ${(s.from * 100).toFixed(4)}%`,
    `${s.color} ${(s.to * 100).toFixed(4)}%`,
  ]);
  return `linear-gradient(90deg, ${stops.join(", ")})`;
}

export function tokensCss(): string {
  const entries = Object.entries(colors);
  const raw = entries.flatMap(([name, pair]) => [
    `  --${name}-light: ${pair.light};`,
    `  --${name}-dark: ${pair.dark};`,
  ]);
  const semantic = entries.map(([name]) => `  --${name}: light-dark(var(--${name}-light), var(--${name}-dark));`);
  const fallbackLight = entries.map(([name]) => `    --${name}: var(--${name}-light);`);
  const fallbackDark = entries.map(([name]) => `    --${name}: var(--${name}-dark);`);
  const scalars = [
    ...Object.entries(fontSize).map(([k, v]) => `  --text-${k}: ${rem(v)};`),
    ...Object.entries(lineHeight).map(([k, v]) => `  --leading-${k}: ${v};`),
    ...Object.entries(space).map(([k, v]) => `  --space-${k}: ${rem(v)};`),
    `  --tracking-label: ${rem(trackingLabel)};`,
    `  --layout-content: ${rem(layout.content)};`,
    `  --layout-gutter: ${rem(layout.gutter)};`,
    `  --layout-date-col: ${rem(layout.dateColumn)};`,
    `  --signal-bar-height: ${layout.signalBarHeight}px;`,
    `  --signal-bar: ${signalGradient()};`,
    `  --radius-sm: ${rem(radius.sm)};`,
    `  --radius-md: ${rem(radius.md)};`,
    `  --font-sans: ${fontStack.sans};`,
    `  --font-mono: ${fontStack.mono};`,
  ];
  return [
    ":root {",
    "  color-scheme: light dark;",
    ...raw,
    ...scalars,
    "}",
    "",
    "@supports (color: light-dark(white, black)) {",
    "  :root {",
    ...semantic.map((line) => `  ${line}`),
    "  }",
    "}",
    "",
    "@supports not (color: light-dark(white, black)) {",
    "  :root {",
    ...fallbackLight,
    "  }",
    "  @media (prefers-color-scheme: dark) {",
    '    :root:not([data-theme="light"]) {',
    ...fallbackDark.map((line) => `  ${line}`),
    "    }",
    "  }",
    '  :root[data-theme="dark"] {',
    ...fallbackDark,
    "  }",
    "}",
    "",
    ':root[data-theme="light"] {',
    "  color-scheme: light;",
    "}",
    "",
    ':root[data-theme="dark"] {',
    "  color-scheme: dark;",
    "}",
    "",
  ].join("\n");
}
