import { jsx } from "hono/jsx";
import { serializeJsonLd, type JsonLd } from "../core/site/jsonld.ts";

export function JsonLdScript(props: { readonly value: JsonLd }) {
  return jsx("script", {
    type: "application/ld+json",
    dangerouslySetInnerHTML: { __html: serializeJsonLd(props.value) },
  });
}
