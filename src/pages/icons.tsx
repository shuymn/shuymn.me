const decorative = { "aria-hidden": "true", focusable: "false" } as const;
const solid = { ...decorative, viewBox: "0 0 24 24", fill: "currentColor" } as const;
const outline = {
  ...decorative,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  "stroke-width": "1.8",
  "stroke-linecap": "round",
  "stroke-linejoin": "round",
} as const;

const common = { ...outline, "stroke-width": "2" } as const;

export function ThemeIcons() {
  return (
    <>
      <svg class="theme-icon theme-icon-system" {...common}>
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>
      <svg class="theme-icon theme-icon-light" {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
      <svg class="theme-icon theme-icon-dark" {...common}>
        <path d="M20 14.85A8 8 0 0 1 9.5 4.35a8 8 0 1 0 10.5 10.5Z" />
      </svg>
    </>
  );
}

export function GitHubIcon() {
  return (
    <svg width="16" height="16" {...solid}>
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

export function KopjeIcon() {
  return (
    <svg width="16" height="16" {...solid}>
      <path d="M12.87 21.96L12.78 21.84Q12.69 21.72 12.41 21.15Q12.12 20.58 11.45 18.44Q10.78 16.31 10.58 16.15Q10.37 15.98 9.66 15.84Q8.95 15.70 7.85 15.66Q6.76 15.62 6.49 15.41Q6.23 15.21 6.02 14.80Q5.82 14.40 5.86 14.13Q5.90 13.87 7.00 13.14Q8.10 12.41 8.44 11.88Q8.79 11.35 9.17 11.00Q9.56 10.66 9.28 10.01Q8.99 9.36 8.99 8.85Q8.99 8.34 9.09 8.20Q9.20 8.06 9.32 8.06Q9.44 8.06 9.76 8.30Q10.09 8.54 10.33 7.63Q10.58 6.72 10.74 6.76Q10.90 6.80 11.04 8.22Q11.19 9.64 11.74 8.06Q12.28 6.47 12.39 6.39Q12.49 6.31 12.61 6.37Q12.73 6.43 12.61 8.12Q12.49 9.80 12.77 10.03Q13.06 10.25 13.42 9.32Q13.79 8.38 14.34 7.73Q14.89 7.08 15.54 6.74Q16.19 6.39 16.61 6.45Q17.04 6.51 17.24 7.08Q17.45 7.65 17.35 8.57Q17.24 9.48 17.02 9.91Q16.80 10.33 16.45 10.70Q16.11 11.07 15.48 11.39Q14.85 11.72 14.74 12.30Q14.64 12.89 15.56 14.93Q16.47 16.96 17.04 17.57Q17.61 18.18 18.20 18.59Q18.79 18.99 18.89 19.07L19.00 19.14A10 10 0 1 0 12.87 21.96Z" />
    </svg>
  );
}

export function XIcon() {
  return (
    <svg width="15" height="15" {...solid}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function EmailIcon() {
  return (
    <svg width="16" height="16" {...outline}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

export function MarkdownIcon() {
  return (
    <svg width="20" height="13" viewBox="0 0 208 128" fill="none" {...decorative}>
      <rect x="6" y="6" width="196" height="116" rx="14" stroke="currentColor" stroke-width="12" />
      <path fill="currentColor" d="M30 98V30h20l20 25 20-25h20v68H90V59L70 84 50 59v39zm125 0-30-33h20V30h20v35h20z" />
    </svg>
  );
}

export function HistoryIcon() {
  return (
    <svg width="14" height="14" {...outline}>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
