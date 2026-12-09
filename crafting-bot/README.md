# NAVTOK Crafting Bot

A Discord bot for the NAVTOK guild (WoW: Forever, Alliance, EU PvP):

- **🧪 My professions**: members tick the special recipes their characters (main + alts) can craft.
- **✨ My BiS enchants**: members pick class + spec. The bot fills in their BiS enchants, and they tick the ones they already have.
- **🔍 Find a crafter** / `/who`: see who can craft a recipe and what mats it takes, then press **Request**.
  The bot opens a thread that pings the crafters, with **Claim** / **Done** / **Cancel** buttons.
- **#recipes board**: every tracked recipe and who can craft it, edited in place.
- **#enchanter-board**: BiS enchants still missing, sorted by how many members need each one, plus who has the formula
  ("❌ NOBODY HAS THE FORMULA"). A menu under the board shows exactly who needs what.

There is no WoW addon. Everything is entered in Discord through one pinned panel, and all personal screens are ephemeral (only you see them).

Serverless: Cloudflare Workers (HTTP interactions, no gateway connection) + Cloudflare D1. It should fit the free tiers easily.

➡️ **First-time setup: [docs/SETUP.md](docs/SETUP.md)**
➡️ **Data that still needs checking: [docs/DATA-REVIEW.md](docs/DATA-REVIEW.md)**

## Commands

| Command | Who | What |
|---|---|---|
| `/crafting` | everyone | Opens the panel privately (same as the pinned panel) |
| `/who recipe:` | everyone | Who can craft it, with autocomplete over all tracked recipes |
| `/ping` | everyone | Health check |
| `/setup-panel` | officers | Posts and pins the start panel in the current channel |
| `/setup-boards recipes: enchanter: requests:` | officers | Posts both boards and sets the requests channel. Running it again moves the boards. |
| `/refresh-boards` | officers | Rebuilds both boards now |
| `/remove-member member:` | officers | Deletes all characters of someone who left (autocomplete) |
| `/remove-character character:` | officers | Deletes one character |

Officers = members with the role in `OFFICER_ROLE_ID` (in `wrangler.toml`), or anyone with Manage Server / Administrator.

## Editing the recipe and BiS lists

Everything game-related lives in two JSON files. No code changes are needed.

- `data/recipes.json`: profession → `emoji` + `categories` → list of recipes:
  ```json
  { "id": "ench-weapon-crusader", "name": "Crusader",
    "mats": [{ "name": "Large Brilliant Shard", "qty": 4 }, { "name": "Righteous Orb", "qty": 2 }],
    "source": "Drop: Scarlet Judges/Spellbinders (W. Plaguelands)",
    "wowheadUrl": "https://…",        // optional, makes the recipe card title a link
    "unverified": true }             // optional: not yet confirmed for Forever
  ```
- `data/bis-enchants.json`: class → spec → slot → `{ "name": "Crusader", "recipeId": "ench-weapon-crusader" }`.
  `recipeId` links to an Enchanting recipe, so the board knows who can do it. Use `null` for enchants that aren't enchanter formulas.

Rules:
- **Never change or reuse a recipe `id`.** Saved data points at ids. You can rename `name` freely.
  If you delete a recipe, members' ticks for it are simply ignored.
- Track only recipes worth asking for: drops, reputation, rare vendor formulas, BiS. Aim for 20–40 per profession.
- Categories with more than 25 recipes are fine. They get split into several menus automatically, and every 4 menus become a page.
- Keys starting with `_` (like `_notes`) are ignored.

Then check and deploy:

```bash
npm run validate-data
```

```bash
npm run deploy
```

The boards rebuild themselves within 10 minutes. Run `/refresh-boards` to see the change right away.

### Adding a profession

Add a new top-level key to `data/recipes.json`:

```json
"Fishing": { "emoji": "🎣", "categories": { "Rare catches": [ { "id": "fish-…", "name": "…", "mats": [], "source": "…" } ] } }
```

Validate and deploy as above. The profession appears in the menu and gets its own section on the #recipes board.
Max 25 professions (one select menu).

### Changing BiS for a spec

Edit the slot in `data/bis-enchants.json`. Players who had ticked the old enchant for that slot get it unticked,
because they now need the new one. Unchanged slots keep their ticks. The same rule applies when a player switches spec.

## How it works

```
Discord ──signed POST──▶ Worker (src/index.ts)
                           ├─ verify Ed25519 signature (src/verify.ts) → 401 if bad
                           ├─ route by command / custom_id (src/router.ts → src/ui/*)
                           ├─ answer within 3 s; slow work (boards, threads) runs after the
                           │  response via waitUntil, then edits the message through the REST API
                           └─ D1 (src/db.ts)
Cron every 10 min ──▶ re-render boards; edits only messages whose content hash changed
```

- **Boards are edited in place.** Each board message's id and content hash are stored in `board_messages`. A rebuild renders
  every message, compares hashes and edits only the changed ones. It posts extra messages when a board grows past Discord's
  limits (4096 chars per embed, 10 embeds / 6000 chars per message) and deletes extras when it shrinks.
  A message someone deleted by hand is re-posted.
- **No double rebuilds.** A D1 lock makes concurrent rebuilds leave a "dirty" flag instead, and the running rebuild does one more round.
- **Personal screens save as you go.** Every menu change is written to D1 straight away, so nothing is lost when you switch pages.
  **💾 Save** rebuilds the boards and confirms.
- **The Done → BiS loop.** When a request for an enchant is marked done, the bot ticks it on the requester's character, in the first
  slot of their BiS list that still needs it. Then the enchanter board updates and the thread is archived.

### Code map

| File | What |
|---|---|
| `src/index.ts` | Worker entry: signature check, routing, cron |
| `src/router.ts` | Commands, components, modals, autocomplete → handlers |
| `src/ui/characters.ts` | Main/alt characters (name modal, remove) |
| `src/ui/professions.ts` | 🧪 My professions screens |
| `src/ui/bis.ts` | ✨ My BiS enchants screens |
| `src/ui/find.ts` | 🔍 Find, `/who`, recipe card |
| `src/ui/requests.ts` | Request threads, Claim / Done / Cancel |
| `src/ui/admin.ts` | Officer commands, start panel |
| `src/boards.ts` | Board rendering + in-place sync + lock |
| `src/embeds.ts` | Embed splitting / packing / limit checks |
| `src/data.ts` | Loads the JSON data, menu chunking, search |
| `src/db.ts` | All SQL |
| `migrations/` | D1 schema (`npm run db:migrate` after adding one) |

## Development

```bash
npm install
```

Type check, tests and data validation in one go:

```bash
npm run check
```

The tests (`test/`) run the real handlers and SQL against an in-memory SQLite (Node's `node:sqlite`) with a fake Discord API.
They cover:
- signature verification, including the full Worker path
- select menu limits (25 options, 5 rows, unique custom_ids) on every screen, with real and oversized data
- board splitting with long content
- in-place sync (edit only changed messages, grow, shrink, re-post deleted ones), plus the lock
- the full find → request → claim → Done → BiS-ticked → board-updated loop

To run the Worker locally, copy `.dev.vars.example` to `.dev.vars`, then:

```bash
npm run db:migrate:local
```

```bash
npm run dev
```

Use `npx wrangler tail` to stream logs from the deployed Worker.
