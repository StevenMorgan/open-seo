import { canonicalUrlKey, normalizeUrl } from "@/server/lib/audit/url-utils";

// One comparison key for targets, ranking URLs, Search Console pages and
// checkpoint pages, so no surface can disagree with another about whether two
// URLs are the same page.

function withScheme(input: string): string {
  const trimmed = input.trim();
  // Any scheme (https://, mailto:) stays; "host:8080/path" is a port, not one.
  return /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
}

/**
 * The stored form of a target: https, lowercase host, no fragment or tracking
 * parameters (the crawler's set, via normalizeUrl). A bare host or path
 * without a scheme is read as https. Null when it is not an http(s) URL.
 */
export function cleanTargetUrl(input: string): string | null {
  const normalized = normalizeUrl(withScheme(input));
  if (!normalized) return null;
  const url = new URL(normalized);
  if (!url.hostname.includes(".")) return null;
  url.protocol = "https:";
  return url.toString();
}

/**
 * The comparison key: upstream's canonicalUrlKey (https, no www, lowercase
 * host, sorted query, no fragment) of the URL with tracking parameters
 * dropped, and a trailing slash ignored on every path except the root.
 */
export function urlKey(input: string): string {
  const key = canonicalUrlKey(normalizeUrl(withScheme(input)) ?? input);
  try {
    const url = new URL(key);
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.replace(/\/+$/, "");
    }
    return url.toString();
  } catch {
    return key;
  }
}

/** A host without its leading www., lowercased; "" when unparseable. */
export function bareHost(urlOrDomain: string): string {
  try {
    return new URL(withScheme(urlOrDomain)).hostname
      .toLowerCase()
      .replace(/^www\./, "");
  } catch {
    return "";
  }
}
