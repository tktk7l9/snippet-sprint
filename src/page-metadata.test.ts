import { describe, expect, it } from "vitest";
import html from "../index.html?raw";

const SITE_URL = "https://snippet-sprint.saitotakuya0719.workers.dev";

function attribute(tag: RegExp): string | undefined {
  return html.match(tag)?.[1];
}

// Share links carry their state in the URL, and social networks do not resolve
// relative image paths, so both have to be spelled out in full.
describe("page metadata", () => {
  it("names one canonical URL", () => {
    expect(attribute(/<link rel="canonical" href="([^"]+)"/)).toBe(`${SITE_URL}/`);
  });

  it("gives the share image as an absolute URL", () => {
    expect(attribute(/<meta property="og:image" content="([^"]+)"/)).toBe(`${SITE_URL}/ogp.png`);
  });
});
