import { jsx } from "hono/jsx";
import { serializeScriptJson, type JsonLd } from "../core/site/jsonld.ts";

export function JsonLdScript(props: { readonly value: JsonLd }) {
  return jsx("script", {
    type: "application/ld+json",
    dangerouslySetInnerHTML: { __html: serializeScriptJson(props.value) },
  });
}
