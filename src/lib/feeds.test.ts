import { afterEach, describe, expect, it, vi } from "vitest";

import { getPrices, keepLastGood, readAllFeeds, readCapped, readFeed, readPrices, usingSampleData } from "./feeds";
import type { FeedResult } from "./types";
import { SOURCES } from "./sources";

const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
<item><title>Bitcoin hits a new high</title><link>https://www.coindesk.com/markets/x</link>
<pubDate>${new Date().toUTCString()}</pubDate><description>A long enough description of bitcoin reaching a new all-time high today.</description></item>
</channel></rss>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("readFeed", () => {
  it("fetches, parses and cleans a feed with a descriptive user agent", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(RSS, { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const result = await readFeed("coindesk");
    expect(result.ok).toBe(true);
    expect(result.stories[0].title).toBe("Bitcoin hits a new high");
    expect(result.stories[0].networks).toEqual(["bitcoin"]);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://www.coindesk.com/arc/outboundfeeds/rss/");
    expect(init.headers["user-agent"]).toMatch(/^Hashwire\/1\.0 \(\+https:\/\/hashwire\.vercel\.app\/about\)$/);
  });

  it.each([
    ["an HTTP error", () => Promise.resolve(new Response("nope", { status: 403 })), "HTTP 403"],
    ["a page that isn't a feed", () => Promise.resolve(new Response("<html>Just a moment…</html>")), "Not an RSS or Atom feed"],
    ["a timeout", () => Promise.reject(Object.assign(new Error("t"), { name: "TimeoutError" })), "Timed out"],
    ["a network error", () => Promise.reject(new TypeError("fetch failed")), "Could not be read"],
  ])("reports %s without throwing or leaking details", async (_, response, message) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn(response));
    const result = await readFeed("coindesk");
    expect(result).toMatchObject({ ok: false, stories: [], error: message });
  });

  it("refuses very large responses", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const big = new Response("x", { headers: { "content-length": String(50 * 1024 * 1024) } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(big));
    expect((await readFeed("coindesk")).error).toBe("Feed is too large");
  });

  it("reports unknown sources", async () => {
    expect((await readFeed("nope")).error).toBe("Unknown source");
  });
});

describe("readPrices", () => {
  it("reads every network's price in one request, with the Demo key when one is set", async () => {
    vi.stubEnv("COINGECKO_API_KEY", "CG-test");
    const fetch = vi.fn().mockResolvedValue(Response.json({ bitcoin: { usd: 78000, usd_24h_change: 1.5, usd_market_cap: 1.5e12 } }));
    vi.stubGlobal("fetch", fetch);
    const prices = await readPrices();
    expect(prices.ok).toBe(true);
    expect(prices.byNetwork.bitcoin.usd).toBe(78000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][1].headers["x-cg-demo-api-key"]).toBe("CG-test");
  });

  it("works without a key, and reports failures without throwing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn().mockResolvedValue(new Response("rate limited", { status: 429 }));
    vi.stubGlobal("fetch", fetch);
    const prices = await readPrices();
    expect(fetch.mock.calls[0][1].headers["x-cg-demo-api-key"]).toBeUndefined();
    expect(prices).toMatchObject({ ok: false, byNetwork: {} });
  });
});

describe("sample data", () => {
  it("is used only when asked for, and never in Vercel production", () => {
    vi.stubEnv("NEWS_SAMPLE_DATA", "1");
    expect(usingSampleData()).toBe(true);
    vi.stubEnv("VERCEL_ENV", "production");
    expect(usingSampleData()).toBe(false);
    vi.stubEnv("NEWS_SAMPLE_DATA", "");
    vi.stubEnv("VERCEL_ENV", "");
    expect(usingSampleData()).toBe(false);
  });

  it("returns every source without touching the network", async () => {
    vi.stubEnv("NEWS_SAMPLE_DATA", "1");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { sample, feeds } = await readAllFeeds();
    const prices = await getPrices();
    expect(sample).toBe(true);
    expect(prices.ok).toBe(true);
    expect(prices.byNetwork.ethereum.usd).toBeGreaterThan(0);
    expect(feeds).toHaveLength(SOURCES.length);
    expect(feeds.every((f) => f.ok && f.stories.length > 0)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("keepLastGood", () => {
  const story = { id: "a", title: "Old but good" } as unknown as FeedResult["stories"][number];
  const good: FeedResult = { slug: "solana", ok: true, fetchedAt: 1_000, stories: [story] };
  const failed: FeedResult = { slug: "solana", ok: false, fetchedAt: 9_000, stories: [], error: "HTTP 429" };

  it("uses the latest attempt when it worked", () => {
    const fresh: FeedResult = { ...good, fetchedAt: 9_000 };
    expect(keepLastGood(fresh, good)).toBe(fresh);
  });

  it("falls back to the last good copy, marked stale, when the latest attempt failed", () => {
    expect(keepLastGood(failed, good)).toEqual({
      slug: "solana",
      ok: false,
      stale: true,
      fetchedAt: 1_000,
      checkedAt: 9_000,
      stories: [story],
      error: "HTTP 429",
    });
  });

  it("reports the failure when there's no good copy", () => {
    expect(keepLastGood(failed, null)).toBe(failed);
    expect(keepLastGood(failed, { ...good, stories: [] })).toBe(failed);
  });
});

describe("readCapped", () => {
  const streamOf = (chunks: string[]) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const c of chunks) controller.enqueue(new TextEncoder().encode(c));
          controller.close();
        },
      }),
    );

  it("reads a response that fits", async () => {
    await expect(readCapped(streamOf(["<rss>", "</rss>"]), 100)).resolves.toBe("<rss></rss>");
  });

  it("stops reading once a response passes the cap, even without a Content-Length", async () => {
    await expect(readCapped(streamOf(["x".repeat(60), "x".repeat(60)]), 100)).rejects.toThrow("Feed is too large");
  });

  it("keeps multi-byte characters split across chunks intact", async () => {
    const bytes = new TextEncoder().encode("é");
    const response = new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.slice(0, 1));
          controller.enqueue(bytes.slice(1));
          controller.close();
        },
      }),
    );
    await expect(readCapped(response, 100)).resolves.toBe("é");
  });
});
