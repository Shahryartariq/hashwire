import "server-only";

import { unstable_cache } from "next/cache";
import { cache } from "react";

import { clusterStories, toCluster } from "./cluster";
import { REFRESH_SECONDS, getPrices, keepLastGood, readAllFeeds, usingSampleData } from "./feeds";
import { SOURCES } from "./sources";
import { MAX_AGE } from "./stories";
import { urlKey } from "./text";
import type { Cluster, FeedResult, FeedState, Story, TopicSlug, Wire } from "./types";

const SOURCE_MAP = new Map(SOURCES.map((s) => [s.slug, s]));

/** What the cache keeps: every story once, the groups as positions in that list, and how each feed did. */
export interface StoredWire {
  stories: Story[];
  groups: number[][];
  feeds: FeedState[];
}

/**
 * The Data Cache refuses entries over 2 MB, and then every page view would read and group the feeds
 * again. A full wire is under 1 MB; past this size the oldest stories are left out.
 */
export const STORED_LIMIT = 1_500_000;

/** Every story once, newest first. The same URL from two feeds is shown under the first source. */
function uniqueStories(feeds: FeedResult[]): Story[] {
  const seen = new Set<string>();
  const stories: Story[] = [];
  for (const feed of feeds) {
    for (const story of feed.stories) {
      const key = urlKey(story.url);
      if (seen.has(key)) continue;
      seen.add(key);
      stories.push(story);
    }
  }
  return stories.sort((a, b) => b.publishedAt - a.publishedAt);
}

/** Groups the stories and packs the result for the cache. */
export function packWire(feeds: FeedResult[], limit = STORED_LIMIT): StoredWire {
  const states: FeedState[] = feeds.map(({ stories, ...feed }) => ({
    ...feed,
    stories: stories.length,
    readable: stories.filter((story) => story.read).length,
  }));
  let stories = uniqueStories(feeds);
  for (;;) {
    const position = new Map(stories.map((story, i) => [story, i]));
    const groups = clusterStories(stories, SOURCE_MAP).map((c) => c.stories.map((story) => position.get(story)!));
    const stored = { stories, groups, feeds: states };
    const size = JSON.stringify(stored).length;
    if (size <= limit || stories.length <= 100) return stored;
    console.warn(`[wire] ${size} bytes is too much to cache; leaving out the oldest stories`);
    stories = stories.slice(0, Math.floor(stories.length * 0.9));
  }
}

/** The wire for one request, rebuilt from what the cache keeps. */
export function unpackWire(stored: StoredWire, now: number, sample: boolean, prices: Wire["prices"]): Wire {
  const clusters = stored.groups.map((group) => toCluster(group.map((i) => stored.stories[i])));
  return { now, sample, stories: stored.stories, clusters, feeds: stored.feeds, prices };
}

/**
 * A feed that didn't load keeps the stories it had in the previous copy, marked as stale, so a
 * source that blocks or times out for a while doesn't vanish. Stories past three weeks still go.
 */
export function withLastGood(feeds: FeedResult[], previous: StoredWire | null, now: number): FeedResult[] {
  if (!previous) return feeds;
  return feeds.map((attempt) => {
    if (attempt.ok) return attempt;
    const state = previous.feeds.find((f) => f.slug === attempt.slug);
    if (!state) return attempt;
    const stories = previous.stories.filter((s) => s.source === attempt.slug && now - s.publishedAt <= MAX_AGE);
    return keepLastGood(attempt, { slug: attempt.slug, ok: true, fetchedAt: state.fetchedAt, stories });
  });
}

/** The copy this server instance last served; a refresh runs right after a view of the old copy. */
let previous: StoredWire | null = null;

/**
 * Reads every feed and groups the stories. Throws when most feeds failed (a network problem on our
 * side rather than the sources'): the cache then keeps serving the last good wire.
 */
async function buildWire(): Promise<StoredWire> {
  const { now, feeds } = await readAllFeeds();
  const loaded = feeds.filter((f) => f.ok).length;
  if (loaded < feeds.length / 2) throw new Error(`only ${loaded} of ${feeds.length} feeds loaded`);
  return packWire(withLastGood(feeds, previous, now));
}

/**
 * Grouping a thousand stories compares every pair, a few hundred milliseconds of CPU, so it runs once
 * per refresh and not per page view. When the copy is older than an hour, the next view still gets it
 * at once and the feeds are read again in the background.
 */
const cachedWire = unstable_cache(buildWire, ["wire", "v1"], { revalidate: REFRESH_SECONDS, tags: ["feeds"] });

async function storedWire(): Promise<StoredWire> {
  try {
    previous = await cachedWire();
    return previous;
  } catch (error) {
    // No copy yet and the feeds didn't load: the pages say so, and the next view tries again.
    console.error(`[wire] ${error instanceof Error ? error.message : "could not be built"}`);
    return { stories: [], groups: [], feeds: [] };
  }
}

/** All stories, grouped, and every price, once per request. */
export const getWire = cache(async (): Promise<Wire> => {
  if (usingSampleData()) {
    const [{ now, feeds }, prices] = await Promise.all([readAllFeeds(), getPrices()]);
    return unpackWire(packWire(feeds), now, true, prices);
  }
  const [stored, prices] = await Promise.all([storedWire(), getPrices()]);
  return unpackWire(stored, Date.now(), false, prices);
});

export function inTopic(cluster: Cluster, topic: TopicSlug): boolean {
  return cluster.stories.some((story) => story.topics.includes(topic));
}

export function fromSource(cluster: Cluster, slug: string): boolean {
  return cluster.sources.includes(slug);
}

export function inNetwork(cluster: Cluster, network: string): boolean {
  return cluster.stories.some((story) => story.networks.includes(network));
}

/** Posts from a network's own team. */
export function official(cluster: Cluster): boolean {
  return cluster.stories.some((story) => SOURCE_MAP.get(story.source)?.kind === "network");
}

/**
 * Simple full-text search over headlines and summaries. Every word must appear, at the start of a
 * word: "eth" finds "Ethereum" and "ETH" but not "method".
 */
export function search(clusters: Cluster[], query: string): Cluster[] {
  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}.+#-]/gu, ""))
    .filter((w) => w.length > 1)
    .slice(0, 8);
  if (words.length === 0) return [];
  const patterns = words.map((word) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(word)}`, "u"));
  return clusters.filter((cluster) =>
    cluster.stories.some((story) => {
      const haystack = `${story.title} ${story.summary ?? ""}`.toLowerCase();
      return patterns.every((pattern) => pattern.test(haystack));
    }),
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
