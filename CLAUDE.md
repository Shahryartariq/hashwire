@AGENTS.md

# Hashwire

Crypto news by blockchain: 22 networks, each with its own page, live price and 24h change. Live: https://hashwire.vercel.app

## Stack

Next.js 16 (App Router), React 19, TypeScript, CoinGecko API, RSS/Atom parsing, Vitest, Playwright.

Package manager: npm. Node.js: >=20.9 (see `package.json`).

## Commands

- `npm run dev`: start the dev server
- `npm run build`: production build
- `npm run lint`: lint
- `npm run typecheck`: type-check
- `npm test`: unit tests
- `npm run test:e2e`: browser tests (Playwright)

Other scripts are in `package.json`.

## Rules

- Never commit to `main`. Work on a branch and open a pull request.
- Before opening a pull request, run `npm run lint`, `npm run typecheck` and `npm test`. CI runs on every pull request.
- Write commit messages and pull request titles as one plain sentence that says what changed.
- Never commit secrets or `.env` files. A new environment variable also goes in `.env.example`, with no real value.
- Request middleware lives in `src/proxy.ts` (the Next.js 16 name for `middleware.ts`). Do not add a `middleware.ts`.
- The feed counts and network counts quoted in `README.md` come from the code. Update the README when you add or remove a feed or a network.
- When behaviour or setup changes, update `README.md` in the same pull request.
