// Helpers for working with loosely-typed Schema.org JSON-LD documents.

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const asString = (value: unknown) => (typeof value === "string" ? value : undefined);

export const asStringArray = (value: unknown) => {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return typeof value === "string" ? [value] : undefined;
};

export function isRecipeNode(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) return false;
  const type = value["@type"];
  return type === "Recipe" || (Array.isArray(type) && type.includes("Recipe"));
}

export function findRecipeJsonLd(value: unknown): Record<string, unknown> | undefined {
  if (isRecipeNode(value)) return value;
  if (!isRecord(value)) return undefined;

  const graph = value["@graph"];
  if (Array.isArray(graph)) {
    return graph.find(isRecipeNode) as Record<string, unknown> | undefined;
  }

  return undefined;
}

export function findRecipeJsonLds(value: unknown): Record<string, unknown>[] {
  if (isRecipeNode(value)) return [value];

  if (Array.isArray(value)) {
    return value.flatMap(findRecipeJsonLds);
  }

  if (!isRecord(value)) return [];

  const graph = value["@graph"];
  if (Array.isArray(graph)) {
    return graph.filter(isRecipeNode) as Record<string, unknown>[];
  }

  return [];
}

export function compactObject<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => {
      if (entry === undefined || entry === null) return false;
      if (typeof entry === "string") return entry.length > 0;
      if (Array.isArray(entry)) return entry.length > 0;
      return true;
    }),
  ) as Partial<T>;
}

/**
 * The value if it is an absolute http(s) URL, otherwise undefined. Anything
 * rendered as a link must pass through this — it keeps `javascript:` and other
 * schemes out of `href`s.
 */
// Scheme, then a host (no userinfo, whitespace or control characters anywhere).
// common targets plain ES with no DOM/Node types, so no URL parser here.
const HTTP_URL = /^https?:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?([/?#][^\s]*)?$/i;

export function httpUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return HTTP_URL.test(trimmed) ? trimmed : undefined;
}

/**
 * The first http(s) URL a JSON-LD value points at: a URL string, a node such as
 * a VideoObject or CreativeWork (its `url`, then `contentUrl`, `embedUrl`,
 * `@id`), or an array of either.
 */
export function schemaUrlOf(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const url = schemaUrlOf(item);
      if (url) return url;
    }
    return undefined;
  }
  if (isRecord(value)) {
    return (
      httpUrl(value.url) ??
      httpUrl(value.contentUrl) ??
      httpUrl(value.embedUrl) ??
      httpUrl(value["@id"])
    );
  }
  return httpUrl(value);
}

/**
 * A JSON-LD `author` (a name string, a Person/Organization node, or an array —
 * the first entry wins) as a name and an optional http(s) link.
 */
export function schemaAuthorOf(value: unknown): { name: string; url?: string } | undefined {
  const first = Array.isArray(value) ? value[0] : value;
  if (typeof first === "string") return first.trim() ? { name: first.trim() } : undefined;
  if (!isRecord(first) || typeof first.name !== "string" || !first.name.trim()) return undefined;
  const url = httpUrl(first.url) ?? httpUrl(first.sameAs);
  return { name: first.name.trim(), ...(url ? { url } : {}) };
}
