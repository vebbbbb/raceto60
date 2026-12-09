# NAVTOK Crafting Bot — Project Brief

## Goal
A Discord bot for our WoW: Forever guild (NAVTOK, Alliance, EU PvP) that gives:

1. An easy overview of which guild members can craft which recipes, so people can find a crafter and ask for enchants/crafts.
2. An overview for our enchanter of every member's BiS enchants and which ones they still lack, so he knows which formulas to farm and who to enchant.

No WoW addon. All data is entered manually by guild members in Discord. The whole point is that manual entry must be fast, and the overviews must be easy to read.

## Hosting / stack (decided)
* Serverless Discord bot on Cloudflare Workers using the HTTP Interactions Endpoint (no gateway connection, no always-on server).
* Cloudflare D1 (SQLite) for storage.
* TypeScript. Deploy with `wrangler`.
* Verify Discord request signatures (Ed25519) on every interaction.
* Respect Discord's 3-second interaction deadline: use deferred responses + follow-up/edit via REST where work may be slow (e.g. rebuilding boards).
* Board messages are edited through the Discord REST API using the bot token (stored as a Worker secret).

## Things only Vebjorn can do
* Create the Discord application + bot in the Developer Portal, copy Application ID, Public Key, Bot Token.
* Create a Cloudflare account and run `wrangler login`.
* Set the Interactions Endpoint URL in the Developer Portal after the first deploy.
* Invite the bot to the server (scopes `bot applications.commands`; minimal permissions: send messages, embed links, manage messages for its own messages, create public threads, send messages in threads, read message history).

## Core design principles
* Track fewer things. Only recipes worth asking for: drops, reputation, rare/vendor-limited formulas, and anything that appears in the BiS table. Skip common trainer recipes and leveling filler. Target ~20–40 tracked recipes per profession.
* One entry point, no commands to remember. A pinned "start" message with buttons. All personal editing happens in ephemeral messages.
* Boards are edited in place, never re-posted. The bot stores message IDs and edits them whenever data changes. No channel spam.
* Pre-fill everything possible. Previously saved selections appear pre-selected. BiS enchants are filled automatically from class + spec; the user only ticks what they already have.
* Data lists (recipes, BiS table) live in JSON files in the repo that an officer can edit and redeploy, without touching code.

## Features
1. **Start panel** (`#crafting-start`): admin command `/setup-panel` posts `⚒️ NAVTOK Crafting [🧪 My professions] [✨ My BiS enchants] [🔍 Find a crafter]`.
2. **🧪 My professions** (ephemeral): pick profession; recipes grouped by category in multi-selects (25 options per select, 5 rows per message, paginate/split); known recipes pre-selected; Save updates the boards; alts supported.
3. **✨ My BiS enchants** (ephemeral): pick class, then spec; show BiS enchant per slot; multi-select "which do you already have?"; Save updates the enchanter board; on spec change keep "have" flags for enchants still in the new spec's list.
4. **🔍 Find a crafter**: modal or `/who <recipe>` with autocomplete (max 25); ephemeral answer with crafters (all characters), mats, Request button.
5. **Request flow**: public thread in `#crafting-requests` named e.g. `Crusader — Kari`, pings crafters, lists mats; Claim (crafter) and Done buttons; Done on a BiS enchant marks it "have" and updates the enchanter board; archive the thread.
6. **Boards**: `#recipes` (one embed per profession, recipe → crafters or "— nobody yet", respecting embed limits, split across messages); `#enchanter-board` (grouped by enchant, sorted by number of members who need it, ✅ who can do it / ❌ NOBODY HAS THE FORMULA, expandable detail). `/setup-boards` posts and stores IDs, `/refresh-boards` rebuilds.
7. **Admin**: role-gated (configurable officer role ID): setup-panel, setup-boards, refresh-boards, remove a member's data.

## Data
* `data/recipes.json`: profession → category → recipes `{ id, name, mats: [{name, qty}], source, wowheadUrl? }`.
* `data/bis-enchants.json`: class → spec → slot → enchant `{ name, recipeId }`.
* Accuracy matters: research WoW: Forever versions; mark anything unconfirmed with `"unverified": true` and list those for review.
* Start with Enchanting fully covered, then Alchemy, Blacksmithing, Engineering, Leatherworking, Tailoring, Cooking, First Aid. Leatherworking matters to Vebjorn personally.

## Build order
1. Scaffold the Worker, signature verification, `/ping`, command registration script, setup guide.
2. D1 schema + migrations.
3. BiS flow + enchanter board.
4. Recipes flow + recipes board.
5. `/who` + autocomplete + request threads.
6. Admin commands, polish, README.

## Done means
* Deployed and working in our server.
* README covering setup, editing JSON + redeploy, adding a profession.
* Tested: signature verification, select menu limits, board splitting when content is long, the Done → BiS-ticked loop.
