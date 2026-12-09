/** Cloudflare Worker entry: Discord HTTP interactions + a cron safety net for the boards. */
import { verifyDiscordRequest } from "./verify";
import { Interaction, Rest } from "./discord";
import { Db } from "./db";
import { gameData } from "./data";
import { makeH } from "./context";
import { route } from "./router";
import { refreshBoards } from "./boards";
import type { Ctx, Env } from "./env";

export async function handleRequest(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  if (request.method === "GET") return new Response("NAVTOK crafting bot is running.");
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const body = await request.text();
  const ok = await verifyDiscordRequest(
    env.DISCORD_PUBLIC_KEY,
    request.headers.get("X-Signature-Ed25519"),
    request.headers.get("X-Signature-Timestamp"),
    body,
  );
  if (!ok) return new Response("Bad request signature", { status: 401 });

  const interaction = JSON.parse(body) as Interaction;
  if (interaction.type === 1) return Response.json({ type: 1 }); // PING -> PONG
  const h = makeH(env, ctx, interaction, gameData(), new Db(env.DB), new Rest(env.DISCORD_BOT_TOKEN));
  const response = await route(h);
  return Response.json(response);
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return handleRequest(request, env, ctx);
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(refreshBoards(new Db(env.DB), new Rest(env.DISCORD_BOT_TOKEN), gameData()));
  },
} satisfies ExportedHandler<Env>;
