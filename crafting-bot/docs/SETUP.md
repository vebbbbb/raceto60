# Setup guide (one-time, ~20 minutes)

Only a Discord server admin with a Cloudflare account can do these steps. You need
Node.js 20+ installed on your computer. Run every command from the `crafting-bot/` folder.

## 1. Create the Discord application

1. Go to <https://discord.com/developers/applications> → **New Application** → name it `NAVTOK Crafting`.
2. **General Information** page: copy the **Application ID** and the **Public Key**.
3. **Bot** page:
   - Press **Reset Token**, copy the **Bot Token**. (Save it somewhere safe; you can't see it again.)
   - Leave all *Privileged Gateway Intents* **off** (the bot doesn't need any).
   - Optional: turn off **Public Bot** so only you can invite it.

## 2. Create the Cloudflare side

```bash
npm install
```

```bash
npx wrangler login
```

Create the database and copy the `database_id` it prints into `wrangler.toml` (replace `REPLACE_WITH_YOUR_D1_DATABASE_ID`):

```bash
npx wrangler d1 create navtok-crafting
```

Create the tables:

```bash
npm run db:migrate
```

Store the three secrets (each command asks you to paste the value):

```bash
npx wrangler secret put DISCORD_APPLICATION_ID
```

```bash
npx wrangler secret put DISCORD_PUBLIC_KEY
```

```bash
npx wrangler secret put DISCORD_BOT_TOKEN
```

Set the officer role: in Discord, turn on *User Settings → Advanced → Developer Mode*, then right-click
the officer role (Server Settings → Roles) → **Copy Role ID**, and put it in `wrangler.toml`:

```toml
OFFICER_ROLE_ID = "123456789012345678"
```

(Anyone with *Manage Server* or *Administrator* also counts as an officer.)

Deploy:

```bash
npm run deploy
```

It prints a URL like `https://navtok-crafting.<your-subdomain>.workers.dev`. Open it in a browser: you should see
"NAVTOK crafting bot is running."

## 3. Connect Discord to the Worker

1. Developer Portal → your app → **General Information** → **Interactions Endpoint URL**: paste the Worker URL → **Save Changes**.
   Discord sends a signed test request; if saving fails, the Public Key secret is wrong.
2. Register the slash commands. Create a file `.dev.vars` (it is git-ignored) from the example:

   ```bash
   cp .dev.vars.example .dev.vars
   ```

   Fill in `DISCORD_APPLICATION_ID`, `DISCORD_BOT_TOKEN` and `DISCORD_GUILD_ID` (right-click the server icon → **Copy Server ID**;
   with it the commands appear instantly), then:

   ```bash
   npm run register
   ```

## 4. Invite the bot

Open this URL (replace `YOUR_APPLICATION_ID`):

```
https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=bot+applications.commands&permissions=309237738496
```

`309237738496` = View Channels, Send Messages, Embed Links, Manage Messages (to pin the panel), Read Message History,
Create Public Threads, Send Messages in Threads. Make sure the bot can see and post in the four channels below
(check channel permission overrides if your server uses private categories).

## 5. Post the panel and boards

Create the channels `#crafting-start`, `#recipes`, `#enchanter-board`, `#crafting-requests`. Ideally make `#recipes`
and `#enchanter-board` read-only for members (the bot still needs to post there).

In `#crafting-start`:

```
/setup-panel
```

Anywhere:

```
/setup-boards recipes:#recipes enchanter:#enchanter-board requests:#crafting-requests
```

Done. Test with `/ping`, then click **✨ My BiS enchants** on the panel.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Portal refuses the Interactions Endpoint URL | Public Key secret wrong, or the Worker isn't deployed. Re-run `npx wrangler secret put DISCORD_PUBLIC_KEY`, then `npm run deploy`. |
| "This interaction failed" | Look at live logs: `npx wrangler tail`. |
| Slash commands missing | Re-run `npm run register` with `DISCORD_GUILD_ID` set. Global commands can take up to an hour. |
| Boards not updating | Run `/refresh-boards`. The boards also re-check themselves every 10 minutes. |
| "missing permissions" from `/setup-boards` | Give the bot View Channel + Send Messages + Embed Links in those channels. |
