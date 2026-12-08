import { describe, expect, it, vi } from "vitest";

import robots from "@/app/robots";

import { clusterStories } from "./cluster";
import { STORED_LIMIT, getWire, packWire, unpackWire, withLastGood } from "./load";
import { SAMPLE_NOW, sampleItems } from "./sample";
import { SOURCES } from "./sources";
import { MAX_AGE, PER_SOURCE, toStories } from "./stories";
import type { FeedResult, Prices, RawItem, Source } from "./types";

const SOURCE_MAP = new Map(SOURCES.map((s) => [s.slug, s]));
const NO_PRICES: Prices = { ok: false, fetchedAt: SAMPLE_NOW, byNetwork: {} };

function sampleFeeds(): FeedResult[] {
  return SOURCES.map((source) => ({
    slug: source.slug,
    ok: true,
    fetchedAt: SAMPLE_NOW,
    stories: toStories(source, sampleItems(source.slug), SAMPLE_NOW),
  }));
}

describe("the cached wire", () => {
  it("comes back with the same groups, in the same order, as grouping the stories directly", () => {
    const stored = packWire(sampleFeeds());
    // Survives the Data Cache's JSON round trip.
    const wire = unpackWire(JSON.parse(JSON.stringify(stored)), SAMPLE_NOW, false, NO_PRICES);
    const direct = clusterStories(stored.stories, SOURCE_MAP);
    expect(wire.clusters.map((c) => c.stories.map((s) => s.id))).toEqual(direct.map((c) => c.stories.map((s) => s.id)));
    expect(wire.clusters.map((c) => [c.id, c.sources, c.latest, c.topics, c.networks])).toEqual(
      direct.map((c) => [c.id, c.sources, c.latest, c.topics, c.networks]),
    );
    expect(wire.clusters.some((c) => c.sources.length > 1)).toBe(true);
  });

  it("keeps every story once, newest first", () => {
    const feeds = sampleFeeds();
    const twice = { ...feeds[1], slug: "copy", stories: feeds[0].stories };
    const { stories } = packWire([...feeds, twice]);
    expect(new Set(stories.map((s) => s.url)).size).toBe(stories.length);
    expect(stories.map((s) => s.publishedAt)).toEqual([...stories.map((s) => s.publishedAt)].sort((a, b) => b - a));
  });

  it("keeps how each feed did without a second copy of its stories", () => {
    const feeds = sampleFeeds();
    feeds[0] = { slug: feeds[0].slug, ok: false, fetchedAt: SAMPLE_NOW, stories: [], error: "HTTP 429" };
    const stored = packWire(feeds);
    expect(stored.feeds[0]).toEqual({ slug: feeds[0].slug, ok: false, fetchedAt: SAMPLE_NOW, error: "HTTP 429", stories: 0, readable: 0 });
    const withText = stored.feeds.find((f) => f.readable > 0)!;
    const source = feeds.find((f) => f.slug === withText.slug)!;
    expect(withText).toMatchObject({ ok: true, stories: source.stories.length, readable: source.stories.filter((s) => s.read).length });
  });

  it("stays under the Data Cache's 2 MB limit by leaving out the oldest stories", () => {
    // The sample three times over, so there are stories to leave out.
    const feeds = sampleFeeds().map((feed) => ({
      ...feed,
      stories: [0, 1, 2].flatMap((k) =>
        feed.stories.map((s) => ({
          ...s,
          id: `${s.id}${k}`,
          url: `${s.url}${s.url.includes("?") ? "&" : "?"}k=${k}`,
          publishedAt: s.publishedAt - k * 86_400_000,
        })),
      ),
    }));
    const full = packWire(feeds);
    expect(JSON.stringify(full).length).toBeLessThan(STORED_LIMIT);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const limit = JSON.stringify(full).length * 0.95;
    const small = packWire(feeds, limit);
    expect(JSON.stringify(small).length).toBeLessThanOrEqual(limit);
    expect(small.stories.length).toBeLessThan(full.stories.length);
    expect(small.stories).toEqual(full.stories.slice(0, small.stories.length));
    vi.restoreAllMocks();
  });

  it("fits a full wire: every feed with 30 long stories", () => {
    const long = (n: number) => "word ".repeat(n).trim();
    const feeds: FeedResult[] = SOURCES.map((s, f) => ({
      slug: s.slug,
      ok: true,
      fetchedAt: SAMPLE_NOW,
      stories: Array.from({ length: PER_SOURCE }, (_, i) => ({
        id: `${f}x${i}`,
        source: s.slug,
        title: `${long(14)} ${f} ${i}`,
        url: `https://www.example-${s.slug}.com/${"path/".repeat(20)}${f}-${i}`,
        publishedAt: SAMPLE_NOW - (f * PER_SOURCE + i) * 60_000,
        summary: long(44),
        topics: ["markets", "defi", "regulation"],
        networks: ["bitcoin", "ethereum", "solana", "cardano"],
        discussion: `https://news.ycombinator.com/item?id=${f}${i}`,
        read: 5,
      })),
    }));
    const stored = packWire(feeds);
    expect(stored.stories).toHaveLength(SOURCES.length * PER_SOURCE);
    expect(JSON.stringify(stored).length).toBeLessThan(STORED_LIMIT);
  });

  it("uses the bundled sample without the network", async () => {
    vi.stubEnv("NEWS_SAMPLE_DATA", "1");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const wire = await getWire();
    expect(wire.sample).toBe(true);
    expect(wire.clusters.length).toBeGreaterThan(50);
    expect(wire.feeds).toHaveLength(SOURCES.length);
    expect(wire.prices.ok).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
});

describe("a feed that stops loading", () => {
  const previous = packWire(sampleFeeds());
  const slug = previous.feeds.find((f) => f.stories > 1)!.slug;
  const failed = (feeds: FeedResult[]) =>
    feeds.map((f) => (f.slug === slug ? { slug, ok: false, fetchedAt: SAMPLE_NOW + 3_600_000, stories: [], error: "HTTP 403" } : f));

  it("keeps its stories from the previous copy, marked as stale", () => {
    const feeds = withLastGood(failed(sampleFeeds()), previous, SAMPLE_NOW);
    const feed = feeds.find((f) => f.slug === slug)!;
    expect(feed).toMatchObject({ ok: false, stale: true, error: "HTTP 403", fetchedAt: SAMPLE_NOW, checkedAt: SAMPLE_NOW + 3_600_000 });
    expect(feed.stories.map((s) => s.id)).toEqual(previous.stories.filter((s) => s.source === slug).map((s) => s.id));
    const state = packWire(feeds).feeds.find((f) => f.slug === slug)!;
    expect(state).toMatchObject({ ok: false, stale: true, stories: feed.stories.length });
  });

  it("stays stale with the time of the last copy that loaded, refresh after refresh", () => {
    const once = packWire(withLastGood(failed(sampleFeeds()), previous, SAMPLE_NOW));
    const twice = withLastGood(failed(sampleFeeds()), once, SAMPLE_NOW).find((f) => f.slug === slug)!;
    expect(twice).toMatchObject({ stale: true, fetchedAt: SAMPLE_NOW });
    expect(twice.stories.length).toBeGreaterThan(0);
  });

  it("drops stories past three weeks, and has nothing to keep without a previous copy", () => {
    const later = SAMPLE_NOW + MAX_AGE + 30 * 24 * 3_600_000;
    expect(withLastGood(failed(sampleFeeds()), previous, later).find((f) => f.slug === slug)).toMatchObject({ ok: false, stories: [] });
    expect(withLastGood(failed(sampleFeeds()), null, SAMPLE_NOW).find((f) => f.slug === slug)).toMatchObject({ ok: false, stories: [] });
  });
});

describe("reading time", () => {
  const source: Source = { ...SOURCES[0], slug: "t", include: undefined, summaries: undefined };
  const post = (i: number): RawItem => ({
    title: `Story number ${i} about a new network upgrade`,
    link: `https://example.com/${i}`,
    date: SAMPLE_NOW - i * 60_000,
    summary: "A summary that is long enough to be shown under the headline.",
    body: `<p>${"word ".repeat(400)}</p>`,
    categories: [],
  });

  it("is worked out for the stories kept, newest first", () => {
    const stories = toStories(source, Array.from({ length: PER_SOURCE + 10 }, (_, i) => post(i)), SAMPLE_NOW);
    expect(stories).toHaveLength(PER_SOURCE);
    expect(stories.every((s) => s.read === 2)).toBe(true);
    expect(stories[0].url).toBe("https://example.com/0");
  });
});

describe("robots.txt", () => {
  it("keeps crawlers off reader views, search results and older-story pages", () => {
    expect(robots().rules).toEqual([{ userAgent: "*", allow: "/", disallow: ["/read/", "/search", "/*?page="] }]);
  });
});
