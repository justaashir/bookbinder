# Bookbinder

Children's picture-book generator. You bring the title (and optionally a story);
it splits pages, illustrates each one, and gives you a PDF.

[![CI](https://github.com/justaashir/bookbinder/actions/workflows/ci.yml/badge.svg)](https://github.com/justaashir/bookbinder/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

<p align="center">
  <img src="docs/screenshot.png" alt="Bookbinder UI — new book form and a generated 10-page picture book" width="640">
</p>

## Run it

Requires [Bun](https://bun.sh) ≥ 1.2.18.

```sh
bun install
cp .env.example .env   # then fill in OPENROUTER_API_KEY and FAL_KEY
bun dev                # opens http://localhost:3001
```

Books and illustrations persist in `./data/` (SQLite + PNGs on disk). Delete
that folder for a clean slate.

> **Cost warning.** Every book burns one anchor image + one image per page on
> [FAL](https://fal.ai) and one chat completion on
> [OpenRouter](https://openrouter.ai). At default settings (Nano Banana Pro,
> 10 pages) that's roughly **$1.65/book**. The New Book form shows a live
> estimate. Cheaper models in the dropdown bring it under $0.50.

## How it works

```
title (+ optional story)
        │
        ▼
  OpenRouter LLM      ── styleGuide, protagonist, per-page bodyText + imagePrompt
        │
        ▼
   FAL text-to-image   ── one "anchor" portrait of the protagonist
        │
        ▼
   FAL image-to-image  ── every page edits against the anchor (locks consistency)
        │
        ▼
  pdf-lib (browser)    ── binds cover + text/image spreads into a PDF
```

- **Bun for everything**: runtime, bundler, HMR (no Vite, no concurrently).
- `Bun.serve` mixes HTML imports (the React SPA) and `/api/*` routes in one process.
- `bun:sqlite` for storage. PNGs live on disk under `./data/assets/` (paths
  stored relative to that root, so the data folder is portable).
- LLM = OpenRouter (any chat model — default `google/gemini-2.5-flash`).
- Images = FAL. Six models in the dropdown; default Nano Banana Pro.
- PDF is built **in the browser** when you click Download — server never
  touches pdf-lib.
- Idempotent worker per book: crashes mid-generation are picked up on the next
  boot (`resumeInFlight`).

## Editing the prompts

Open **Settings** in the UI. All five prompt templates (analyzer system/user
prompts for both story-supplied and from-title flows, plus the anchor image
prompt) are editable. Placeholders like `{{title}}` are substituted at request
time. Each card has a Reset button to restore the default.

## Develop

```sh
bun run dev         # hot reload
bun test            # tests
bun run typecheck   # tsc --noEmit
bun run check       # biome lint + format
bun run format      # biome --write
```

This is a self-host tool — no auth, no rate limiting, no multi-tenancy. Run it
behind your own firewall (or just on `localhost`).

## License

MIT — see [LICENSE](LICENSE).
