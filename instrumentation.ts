// Next.js calls register() once when the server starts. The server-only work is
// imported inside the nodejs check so the edge bundle never pulls in better-sqlite3.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { onServerStart } = await import("./lib/server/startup");
    await onServerStart();
  }
}
