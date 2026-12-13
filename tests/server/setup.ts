// Runs before every test file: an in-memory database, so no test writes data/app.db,
// and the default model provider with no key, so no test can reach a paid API.
process.env.DB_PATH = ":memory:";
process.env.LLM_PROVIDER = "ollama";
delete process.env.GROQ_API_KEY;
delete process.env.HAND_MINUTES;
