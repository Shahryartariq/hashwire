# Hashwire

**Live: [hashwire.vercel.app](https://hashwire.vercel.app)**

Crypto and blockchain news, network by network. Hashwire reads 38 feeds every hour: crypto newsrooms, the networks' own teams, research and security teams, and exchanges. It tags every story with the blockchains it's about. Pick Bitcoin, Ethereum, Solana or any of 22 networks to read only that network's news, next to its price and 24-hour change.

<p align="center">
  <img src="docs/screenshot.png" alt="Hashwire front page: a strip of networks with prices, the most covered story in an aubergine band, then the latest crypto news grouped by age" width="72%">
  &nbsp;
  <img src="docs/screenshot-mobile.png" alt="Hashwire's Bitcoin page on a phone in dark mode, with price, 24-hour change, market cap and Bitcoin news" width="22%">
</p>

| Lighthouse | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Mobile | 95–99 (local production build; it varies between runs) | 100 | 100 | 100 |
| Desktop | 100 | 100 | 100 | 100 |

## Features

- **A page for every network.** 22 networks, from Bitcoin and Ethereum to layer 2s like Arbitrum and Base, each at `/network/<name>`. A page shows its price, 24-hour change and market cap, links to the network's own posts, and lists only the news about it.
- **Networks on every story.** Each story carries chips for the networks it mentions, and every chip links to that network's page.
- **Prices up front.** A strip of the largest networks by market cap with prices and 24-hour changes leads the front page. A [networks table](https://hashwire.vercel.app/networks) lists all 22 with this week's story count. Rises are green with ▲ and falls red with ▼, so colour is never the only signal.
- **One story, all its coverage.** Reports of the same news are grouped automatically. A network team's own post leads when there is one, and the other coverage is listed under it.
- **Official posts are marked**, so a network's own announcement is never confused with reporting about it.
- **Eight topics:** markets, ETFs and institutions, regulation, DeFi, stablecoins, hacks and security, exchanges, development.
- **Two ways to read every story:** "Read on CoinDesk ↗" opens the original, and "Read here · 2 min" opens the reader view when the feed carries the full post. Each story is a headline, a two-line summary and one line of links, with room to breathe.
- **Biggest 24-hour moves**, the most covered stories of the week, search (whole words, paged, with a shortcut to the network, topic or source you named), 30 stories a page with older pages behind them, a "new since your last visit" marker, an [RSS feed](https://hashwire.vercel.app/feed.xml) for everything and one for each network (`/network/bitcoin/feed.xml`), and it works without JavaScript.
- **Forgiving addresses:** `/network/btc`, `/network/Bitcoin` and `/topic/DeFi` go to the right page; `/network`, `/feed` and other guessed paths redirect instead of showing a 404.
- **Reader view:** when a feed carries the whole post, the story gets a "Read here · 4 min" link. It opens the text alone on a quiet page: no menus, prices, sidebar or footer, a serif reading font, a reading-progress bar, and text size, typeface and theme settings that are remembered. The text comes only from the publisher's own feed (never scraped from their website), images and embeds stay on the original, every page links to it, and reader pages are kept out of search engines. The [sources page](https://hashwire.vercel.app/sources) shows which feeds carry full posts.
- **Light, dark or system theme:** switch in the header. Your choice is saved in your browser and applied before the page paints, so a dark page never flashes white. Without a choice, the site follows your system setting.

### Sources

| Newsrooms | Network teams | Research, security and protocols | Exchanges |
|---|---|---|---|
| CoinDesk, Cointelegraph, Decrypt, The Block, Bitcoin Magazine, CryptoSlate, The Defiant, DL News, Unchained, Protos, Bitcoinist, NewsBTC, CryptoPotato, U.Today, BeInCrypto, Cryptonews, CoinGape, Cryptopolitan, The Daily Hodl, Crypto Briefing | Ethereum Foundation, Bitcoin Optech, Bitcoin Core, Solana, Sui, Base, Arbitrum | Ethereum Research, Ethereum Magicians, Delving Bitcoin, Vitalik Buterin, a16z crypto, Chainalysis, Glassnode, OpenZeppelin, SlowMist | Kraken (listings and new features), Bitfinex |

Market news sites lose their price predictions, "AI predicts…" pieces and live blogs, and sites that also cover stocks, fraud or AI keep only their crypto stories (both filters are in `src/lib/sources.ts`, with unit tests). Every feed was tested from Vercel before it was added. Many network teams (Polygon, Cardano, NEAR, Avalanche, Chainlink, TON, Ripple and others) don't publish a working feed, and Coinbase blocks Vercel; their news still reaches their network pages through the newsrooms. Sites that republish other outlets' stories word for word are left out, so a story's source count stays honest.

Prices come from [CoinGecko](https://www.coingecko.com/). Hashwire shows each story's headline, a short excerpt when the feed provides one, and a link to the original article. Its reader view shows only the text a publisher puts in its own feed; it never copies articles from publishers' websites. Nothing on the site is investment advice.

## Tech stack

| Area | Choice |
|---|---|
| Framework | [Next.js 16](https://nextjs.org) (App Router, Server Components, Route Handlers, Proxy) |
| Language | TypeScript (strict) |
| UI | React 19, hand-written CSS, Archivo variable font self-hosted and trimmed to the weights and widths in use (57 KB) |
| Feeds | RSS 2.0, RSS 1.0 and Atom parsed with [fast-xml-parser](https://github.com/NaturalIntelligence/fast-xml-parser); text cleaned with [entities](https://github.com/fb55/entities) |
| Prices | CoinGecko `/simple/price`, one request for every network |
| Caching | `unstable_cache`: the grouped stories in one entry, rebuilt every hour; prices for 10 minutes; reader pages for a day |
| Tests | Vitest (134 unit and API tests), Playwright (113 end-to-end runs on desktop and mobile), axe-core accessibility checks |
| CI | GitHub Actions: dependency audit, lint, type check, unit tests, build, end-to-end tests; CodeQL security analysis; Dependabot monthly updates |
| Hosting | Vercel |

## How it works

```
38 RSS/Atom feeds ──▶ fetch + parse ──▶ clean + filter ──▶ networks + topics ──▶ group ──▶ pages, RSS, sitemap
CoinGecko prices ──▶ fetch + validate ───────────────────────────────────────────────────▶ strip, tables, network pages
```

- **The feeds are read once an hour, not per visit** (`src/lib/load.ts`). One cached entry holds the cleaned, grouped stories; every page view reuses it, and the next refresh runs in the background. A slow or broken feed times out after 10 seconds and never holds up the rest. When a feed that worked before starts failing (a 403, a rate limit, a timeout), its last stories stay up and the sources page says how old they are. If most feeds fail at once, the previous copy stays up. Prices are cached on their own for 10 minutes; if CoinGecko is down, the news still works and the prices are simply left out.
- **Crawlers skip the pages that cost the most and aren't indexed anyway**: reader views, search results and older-story pages (`robots.ts`).
- **Everything after the fetch is pure functions with unit tests**: parsing (`parse.ts`), cleaning and filtering (`stories.ts`), network tagging (`networks.ts`), prices (`prices.ts`), topics (`topics.ts`) and grouping (`cluster.ts`).
- **Feed text and API data are untrusted.** HTML becomes plain text rendered by React. Links must be `http(s)`, tracking parameters are removed, and responses over 5 MB are refused. Price fields that aren't positive finite numbers are dropped.
- **Feeds get cleaned up per source.** Bitcoin Magazine repeats its name and headline at the start of every summary; CryptoSlate ends each one with "Read the full story on CryptoSlate". Both are stripped. Decrypt's AI stories, The Block's explainers, Cointelegraph's daily round-up and Kraken's event posts are left out.

### How stories are tagged with networks

Each network has a rule for its names, products and people, plus case-sensitive rules for its ticker (`src/lib/networks.ts`). The tricky part is that several names are ordinary words:

| Network | Counts | Doesn't count |
|---|---|---|
| Base | "on Base", "Base app", "Coinbase's Base" | "base rates" |
| Avalanche | "Avalanche L1", "Ava Labs", "AVAX" | "an avalanche of liquidations" |
| Optimism | "OP Mainnet", "OP Stack", "Superchain" | "a wave of optimism" |
| NEAR | "NEAR" in capitals, "NEAR Protocol" | "near even" |
| Dogecoin | "Dogecoin" | "DOGE" alone (also a US government department) |
| Ethereum | "Ethereum", "ETH", "Glamsterdam" | "layer 2" alone (Bitcoin has them too) |

Posts from a network's own blog are always tagged with that network. The unit tests pin all of these cases.

### How stories are grouped

Two stories from different sources, published within three days of each other, are the same news when:

1. their headlines share at least three words and 30% of all their words, or
2. they share words that **no other story on the wire uses**, scoring 2 for a word in both headlines, 1 for a word in one headline and 0.5 for a word only in the summaries, with a total of at least 3.

Crypto newsrooms use the same vocabulary all day, so the bar is high. "SEC division views Canton Coin as digital commodity" and "SEC ruling lifts Canton Coin 6%" group together, because they share *Canton* and *Coin*. "South Korea's ruling party…" doesn't join them, because the shared word *ruling* means something else. The unit tests check these cases against a saved snapshot of the real feeds.

## SEO

- A unique title, description, canonical URL and social image on every page. Network and topic pages get their own generated images.
- 22 network pages, 8 topic pages and 38 source pages are indexable landing pages ("Solana (SOL) news and price today"), each with its own introduction.
- `sitemap.xml` lists every page with the time of its newest story; `robots.txt` points to it. Search results and page 2 onward of any list are `noindex, follow`, with their own canonical URL.
- Structured data: `WebSite` with a search action and an `ItemList` on the home page; `CollectionPage`, `ItemList` and a `BreadcrumbList` (Hashwire, Networks, network) on section pages; `BreadcrumbList` on the sources and about pages.
- RSS `<link rel="alternate">` on every page (network pages list their own feed first), a web app manifest and icons. Unknown networks, topics and sources return a real `404`; `?page=1` redirects to the address without it, so each page has one URL.
- Google Search Console verification through `GOOGLE_SITE_VERIFICATION`.

## Security and accessibility

- A strict Content Security Policy with a fresh nonce on every request (`src/proxy.ts`), plus `X-Frame-Options`, `Referrer-Policy`, HSTS and a `Permissions-Policy` that switches everything off. Network colours are drawn as SVG fills so that no inline styles are needed.
- No secrets required. The optional CoinGecko key stays on the server.
- Feed downloads time out after 10 seconds and are read in pieces with a 5 MB cap, so a feed that sends no `Content-Length` can't hold an unbounded download in memory. A feed that worked before and starts failing keeps its last good copy.
- [`/.well-known/security.txt`](https://hashwire.vercel.app/.well-known/security.txt) and [SECURITY.md](SECURITY.md) say how to report a problem privately. CI fails on high or critical advisories in production dependencies, and CodeQL scans every pull request.
- Feed HTML shown in the reader view is cleaned with [sanitize-html](https://github.com/apostrophecms/sanitize-html) to an allowlist of text elements: no scripts, styles, event handlers, forms, iframes or images; links are made absolute, limited to http(s) and mailto, and marked `nofollow`.
- Google Analytics is opt-in through `GA_MEASUREMENT_ID` and loads under the same nonce-based policy.
- Landmarks, a skip link, visible focus, one `h1` per page, readable contrast in both themes, and price changes spoken in words ("up 1.7% in 24 hours"). The networks table has a caption and row headers and can be scrolled with the keyboard. End-to-end tests run axe-core on every page type and fail on any serious WCAG 2.1 AA issue.

## Run it locally

You need Node.js 20.9 or newer.

```bash
npm install
npm run dev                      # http://localhost:3000, live feeds and prices
```

To work offline, use the built-in snapshot of the real feeds and prices (taken on 4 November 2026):

```bash
NEWS_SAMPLE_DATA=1 npm run dev
```

### Environment variables

All are optional.

| Name | What it does |
|---|---|
| `COINGECKO_API_KEY` | A free CoinGecko Demo key. Prices work without it; with it, the rate limit is higher. |
| `SITE_URL` | Public address for canonical links, the sitemap and social cards. Defaults to `https://hashwire.vercel.app` on Vercel and `http://localhost:3000` elsewhere. |
| `GA_MEASUREMENT_ID` | Google Analytics 4 measurement ID (`G-…`). When unset, nothing from Google loads. |
| `GOOGLE_SITE_VERIFICATION` | The `content` value of Google Search Console's HTML tag verification. |
| `NEWS_SAMPLE_DATA` | Set to `1` to use the snapshot in `src/lib/fixtures` instead of live feeds and prices. Ignored in Vercel production. |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` / `npm start` | Build and run the production server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate route types and run the TypeScript compiler |
| `npm test` | Unit and API tests (Vitest) |
| `npm run test:e2e` | End-to-end and accessibility tests with Playwright, against the production build and the snapshot |

Before running `npm run test:e2e` the first time, install the browser with `npx playwright install chromium`, and build with `NEWS_SAMPLE_DATA=1 npm run build`.

## Adding a network or a source

- **Network:** add an entry to `NETWORKS` in `src/lib/networks.ts` with its name, ticker, CoinGecko id, colour, homepage, a one-line description and matching rules. Add a test case for a headline that should match, and one that shouldn't.
- **Source:** add an entry to `SOURCES` in `src/lib/sources.ts`. Set `network` if it's a network's own blog, and `include` to filter its posts. Then add a few items for it to `src/lib/fixtures/snapshot.json`; a unit test checks that every source has sample data.

## Deploy to Vercel

1. Import this repository in Vercel. It detects Next.js; there are no settings to change.
2. Optionally add `COINGECKO_API_KEY`, `GA_MEASUREMENT_ID` and `GOOGLE_SITE_VERIFICATION` under **Settings → Environment Variables**.
3. Deploy. Every push to `main` deploys again.

## Project structure

```
src/
  app/
    page.tsx                  Front page: network strip, lead story, wire
    networks/                 All networks with prices
    network/[slug]/           One network: price, official posts, its news (+ social image)
    topic/[slug]/, source/[slug]/, sources/, about/, search/
    read/[id]/                Reader view (noindex)
    feed.xml/route.ts         Hashwire's own RSS feed
    sitemap.ts, robots.ts, manifest.ts, opengraph-image.tsx, apple-icon.tsx, icon.svg
    layout.tsx, not-found.tsx, error.tsx, globals.css
  components/                 Frame, network strip, table, chips, prices, lead, story list, side panels,
                              theme switch, reader settings
  lib/
    networks.ts               The 22 networks and how stories are matched to them
    prices.ts                 CoinGecko request, validation and number formatting
    sources.ts                The 38 feeds and their filters
    feeds.ts                  Fetching and caching (server only)
    parse.ts                  RSS and Atom parsing
    reader.ts                 Reader view: cleaning feed HTML, reading time
    theme.ts                  Theme and reader settings, and the script that applies them before paint
    stories.ts, text.ts       Cleaning, filtering, safe URLs
    topics.ts                 Topic rules and page copy
    cluster.ts                Grouping reports of the same news
    load.ts                   One wire per request, filters, search
    time.ts, site.ts, csp.ts, analytics.ts, og.tsx
    fixtures/                 Saved feed and price snapshots for development and tests, and
                              placeholder full text for two sample stories (reader view tests)
  proxy.ts                    Content Security Policy with nonces; 404 for unknown sections
e2e/                          Playwright tests
```

Hashwire is the sister site of [Tensorwire](https://github.com/Shahryartariq/tensorwire), which does the same for AI news. Both share the same feed pipeline.

## Credits

Headlines, excerpts and the post text shown in the reader view belong to their publishers, come from their public feeds, and link to the original articles. Prices by CoinGecko. Built by [Muhammad Shehryar](https://github.com/Shahryartariq).

## License

[MIT](LICENSE)
