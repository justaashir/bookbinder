# Bookbinder

Children's picture-book generator. You bring the title (and optionally a story);
it splits pages, illustrates each one, and gives you a PDF.

## Run it

```sh
bun install
cp .env.example .env   # then fill in OPENROUTER_API_KEY and FAL_KEY
bun dev                # opens http://localhost:5173
```

Books and illustrations persist in `./data/` (SQLite + PNGs on disk). Delete
that folder for a clean slate.

## Stack

- Bun for everything: runtime, bundler, HMR (no Vite, no concurrently)
- `Bun.serve` mixes HTML imports (the React SPA) and `/api/*` routes in one process
- `bun:sqlite` for storage, plain PNGs on disk under `./data/assets/`
- OpenAI (gpt-5-mini) for story analysis, FAL for illustrations (polled, no webhooks)
- pdf-lib in the browser to bind the final PDF

## Editing the prompts

Open **Settings** in the UI. All five prompt templates (analyzer system/user
prompts for both story-supplied and from-title flows, plus the anchor image
prompt) are editable. Placeholders like `{{title}}` are substituted at request
time. Each card has a Reset button to restore the default.
