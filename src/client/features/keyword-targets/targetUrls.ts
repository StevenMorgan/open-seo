import { pagePath } from "@/client/features/search-performance/SearchPerformanceColumns";

/** A host without scheme, "www." or path, for comparing sites. */
export function bareHost(urlOrDomain: string) {
  return urlOrDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}

/**
 * A path typed on its own ("/valves/ball") is a page on the project's site;
 * anything else is sent as typed and checked by the server.
 */
export function toTargetUrl(input: string, domain: string | null | undefined) {
  const value = input.trim();
  if (!value.startsWith("/") || !domain) return value;
  return `https://${domain.replace(/^https?:\/\//, "").replace(/\/+$/, "")}${value}`;
}

/** A page as its path: every target shares the project's origin. */
export function targetPath(url: string) {
  return pagePath(url);
}
