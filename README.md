# Market Count

Builds your market size slide from Eurostat firm counts.

Live: https://ai-agents-founders-hetic-26.ericzou.dev/

## What it does

Market Count builds the market slide of an investor deck for an EU founder who sells to businesses. The founder describes the product and picks a country. A small open-weight model proposes three Eurostat activity groups, and the founder picks one group and the firm size bands before any number is fetched. The app then fetches the firm counts from Eurostat with a link to each table. The model drafts three assumptions with low, base and high values: the share of these firms that fit, the price per firm per month and the share of SAM won in 3 years. The founder approves, edits or rejects each one, and a rejection needs a reason that the model uses for its redraft. Code computes TAM, SAM and SOM and shows which assumption moves SOM most. The finished slide has the formulas, the sources, three investor questions and the run stats, and the founder copies it as Markdown.

The form comes filled with a sample product (project tracking software for small architecture firms in France), so a first run needs no typing. The sample is made up and describes no existing company.

## How it works

```mermaid
flowchart TD
    A["Founder: product description and country"] --> B["Code: keyword shortlist of up to 20 NACE groups"]
    B --> C["Model: picks 3 groups with a reason each"]
    C --> G1{{"Checkpoint 1: founder picks the group and size bands"}}
    G1 --> D["Code: Eurostat sbs_sc_ovw counts, 8 s timeout, 7-day cache, bundled snapshot"]
    D --> E["Model: drafts 3 assumptions with low, base and high values"]
    E --> F["Code: TAM, SAM, SOM and how far each assumption moves SOM"]
    F --> G2{{"Checkpoint 2: founder approves, edits or rejects each assumption"}}
    G2 -- "reject with a reason" --> R["Model: redrafts that assumption"]
    R --> G2
    G2 -- "all three approved" --> Q["Model: 3 investor questions"]
    Q --> S["Slide: TAM, SAM, SOM, formulas, Eurostat links, run stats, Copy Markdown"]
```

Every model step sends one request to Ollama's `/api/chat` with a strict JSON schema. Code then checks the answer, for example that base is not above high and that any number in the model's text appears in its input. A failed answer gets up to two more tries, every failure shows in the step log, and a labelled fallback covers a step that fails all three times. Export stays locked until every assumption is approved. The `?drill=1` switch cuts the first draft answer in half so a demo can show a handled error.

## Run it locally

Requirements: Node.js 22, npm and Ollama. No API key and no GPU are needed.

1. Install Ollama from https://ollama.com/download.
2. Download the open-weight model (2.5 GB, Apache 2.0): `ollama pull qwen3:4b-instruct-2507-q4_K_M`
3. Create the env file: `cp .env.example .env`. The defaults work with a local Ollama. Clear the two Umami ids in `.env` if you do not want page views sent to the project's analytics.
4. Start the app: `PORT=3000 ./run.sh`
5. Open http://127.0.0.1:3000.

`run.sh` runs `npm ci` and `npm run build`, runs `ollama pull` when Ollama is installed (nothing to download when the model is already there), and starts the app on `$PORT`, bound to 127.0.0.1. Health check: `curl -fsS http://127.0.0.1:3000/api/health`.

Optional: set `LLM_PROVIDER=groq` and `GROQ_API_KEY` in `.env` to use the Groq free tier model `openai/gpt-oss-20b` instead of Ollama. The live site does not use it, and no test run has used it.

## Tests

`./test.sh` runs the TypeScript check and the unit and API tests with vitest (21 files, 166 tests). The demo story test in `e2e/` runs with Playwright against a running app: `cd e2e && npm ci && npx playwright install chromium && BASE_URL=http://127.0.0.1:3000 npx playwright test`.

## Stack and declared libraries

- Next.js 15.5 (App Router) and React 19.1 in TypeScript 5, on Node.js 22. The app started from create-next-app.
- SQLite through better-sqlite3 for runs, model calls, the step log and the Eurostat cache (`data/app.db`).
- zod 4 for the model answer schemas, lucide-react for icons, and the Newsreader, Public Sans and IBM Plex Mono fonts from @fontsource.
- Ollama serving `qwen3:4b-instruct-2507-q4_K_M` (Qwen team, Apache 2.0). No agent framework and no model SDK: the server calls Ollama and Groq with `fetch`.
- Eurostat dissemination API, dataset `sbs_sc_ovw`, indicator `ENT_NR`. Public, no key.
- Umami, self-hosted and cookieless, for page analytics. Events never include the product description.
- vitest and Playwright for tests.

## Data, privacy and limits

The app stores the founder's product description and public Eurostat counts. It has no accounts and stores no personal data about third parties. The model runs on the same server as the app, so the description goes to no model provider. The server deletes runs older than 30 days each time it starts.

Eurostat gives firm size bands only for three-digit activity groups, so a group often holds more than the founder's buyers (group 71.1 counts engineering consultancies as well as architects). The latest Eurostat year for France in the sample is 2024. The app covers businesses in 31 countries (EU, EEA and Switzerland). The 10 finished test runs took 2 min 13 s to 4 min 31 s each on the 8-core CPU of the live server, and one model queue serves every user. The time saved has not been measured yet: the slide shows a hand time next to the run time only when `HAND_MINUTES` is set, and it is empty.

## AI disclosure

AI tools were used to build Market Count. Claude Code agents (Anthropic, Claude Opus) ran a scripted pipeline that did the market research and the UI design, wrote the code and tests, drafted the writeup and README, and edited the demo video. I set the direction, tested the product and reviewed the submission. Market Count uses only free models at runtime: Qwen3 4B Instruct, an open-weight model served by Ollama on the same server as the live site, and an optional Groq free tier model that is off on the live site.

A typical run makes 5 model calls and uses about 3,600 tokens. The 10 finished test runs on 2026-12-13 used 3 to 7 calls and 2,333 to 5,363 tokens each. A test fails if the code reads `OPENAI_API_KEY`, calls `api.openai.com` or imports the `openai` package.

## License

MIT, see `LICENSE`.
