# Market Count

Market Count helps an EU B2B founder build the market slide of an investor deck: it fetches official Eurostat firm counts with links, has the founder approve every other assumption, does the TAM, SAM and SOM arithmetic in code and shows which assumption moves the result most.

Live: https://ai-agents-founders-hetic-26.ericzou.dev

## Run

Requirements: Node.js 22 and Ollama.

1. Install Ollama from https://ollama.com/download.
2. Pull the open-weight model (2.5 GB, Apache 2.0):
   `ollama pull qwen3:4b-instruct-2507-q4_K_M`
3. Create the env file: `cp .env.example .env`. The defaults work with a local Ollama. No key is needed; `GROQ_API_KEY` is optional and used only when `LLM_PROVIDER=groq`.
4. Start the app: `PORT=3000 ./run.sh`
5. Open http://127.0.0.1:3000.

`run.sh` installs the dependencies, builds the app and starts it on `$PORT`, bound to 127.0.0.1. Health check: `curl -fsS http://127.0.0.1:3000/api/health`.

## Test

`./test.sh` runs the TypeScript check and the unit and API tests (vitest). The demo story test in `e2e/` runs with Playwright against a running app.

## AI disclosure

This project was built with the help of AI coding tools (Claude Code by Anthropic). Every line was reviewed and run by the author.

At runtime the agent uses only free models: the open-weight `qwen3:4b-instruct-2507-q4_K_M` on Ollama by default, or the Groq free tier (`openai/gpt-oss-20b`) when `LLM_PROVIDER=groq`. No paid model or paid API plan is used at runtime.

## License

MIT, see `LICENSE`.
