/**
 * Registers the slash commands with Discord.
 *   DISCORD_APPLICATION_ID=... DISCORD_BOT_TOKEN=... npm run register
 * Set DISCORD_GUILD_ID to register for one server only (shows up instantly).
 * Values are also read from .dev.vars if present.
 */
import { readFileSync, existsSync } from "node:fs";
import { COMMANDS } from "../src/commands";

const vars: Record<string, string> = {};
if (existsSync(".dev.vars")) {
  for (const line of readFileSync(".dev.vars", "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (m) vars[m[1]] = m[2];
  }
}
const get = (k: string) => process.env[k] || vars[k] || "";
const appId = get("DISCORD_APPLICATION_ID");
const token = get("DISCORD_BOT_TOKEN");
const guildId = get("DISCORD_GUILD_ID");
if (!appId || !token) {
  console.error("Set DISCORD_APPLICATION_ID and DISCORD_BOT_TOKEN (env or .dev.vars).");
  process.exit(1);
}

const url = guildId
  ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
  : `https://discord.com/api/v10/applications/${appId}/commands`;

const res = await fetch(url, {
  method: "PUT",
  headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify(COMMANDS),
});
if (!res.ok) {
  console.error(`❌ ${res.status}: ${await res.text()}`);
  process.exit(1);
}
console.log(`✅ Registered ${COMMANDS.length} commands ${guildId ? `in server ${guildId}` : "globally (can take up to an hour to appear)"}.`);
