export interface Env {
  DB: D1Database;
  DISCORD_APPLICATION_ID: string;
  DISCORD_PUBLIC_KEY: string;
  DISCORD_BOT_TOKEN: string;
  OFFICER_ROLE_ID?: string;
}

/** What handlers need besides the env: a way to keep working after the response is sent. */
export interface Ctx {
  waitUntil(promise: Promise<unknown>): void;
}
