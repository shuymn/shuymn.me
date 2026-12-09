const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export function instanceHost(input: string): string | undefined {
  let value = input.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  if (scheme) {
    if (!/^https?$/i.test(scheme[1] ?? "")) return undefined;
    value = value.slice(scheme[0].length);
  } else {
    const handle = /^@?[\w.-]+@/.exec(value);
    if (handle) {
      value = value.slice(handle[0].length);
      if (/[/?#]/.test(value)) return undefined;
    }
  }
  const authority = (value.split(/[/?#]/)[0] ?? "").replace(/\.$/, "");
  if (!authority || /[^\p{L}\p{M}\p{N}.-]/u.test(authority)) return undefined;
  let host: string;
  try {
    host = new URL(`https://${authority}`).hostname;
  } catch {
    return undefined;
  }
  const labels = host.split(".");
  if (host.length > 253 || labels.length < 2 || /^\d+$/.test(labels.at(-1) ?? "")) return undefined;
  return labels.every((label) => LABEL.test(label)) ? host : undefined;
}
