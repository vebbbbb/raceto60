/** Slash command definitions (registered by scripts/register-commands.ts). */

const STRING = 3;
const CHANNEL = 7;
const GUILD_TEXT = 0;
const GUILD_ONLY = { contexts: [0], integration_types: [0] };

export const COMMANDS = [
  { name: "ping", description: "Check that the crafting bot is alive", ...GUILD_ONLY },
  { name: "crafting", description: "Open the crafting menu (professions, BiS enchants, find a crafter)", ...GUILD_ONLY },
  {
    name: "who",
    description: "Who can craft a recipe?",
    ...GUILD_ONLY,
    options: [{ type: STRING, name: "recipe", description: "Start typing a recipe or enchant name", required: true, autocomplete: true }],
  },
  { name: "setup-panel", description: "Officers: post the crafting start panel in this channel", ...GUILD_ONLY },
  {
    name: "setup-boards",
    description: "Officers: post the recipe and enchanter boards and set the requests channel",
    ...GUILD_ONLY,
    options: [
      { type: CHANNEL, name: "recipes", description: "Channel for the recipe board (e.g. #recipes)", required: true, channel_types: [GUILD_TEXT] },
      { type: CHANNEL, name: "enchanter", description: "Channel for the enchanter board (e.g. #enchanter-board)", required: true, channel_types: [GUILD_TEXT] },
      { type: CHANNEL, name: "requests", description: "Channel where request threads are created (e.g. #crafting-requests)", required: true, channel_types: [GUILD_TEXT] },
    ],
  },
  { name: "refresh-boards", description: "Officers: rebuild both boards now", ...GUILD_ONLY },
  {
    name: "remove-member",
    description: "Officers: remove all characters of a member who left the guild",
    ...GUILD_ONLY,
    options: [{ type: STRING, name: "member", description: "Start typing a character or Discord name", required: true, autocomplete: true }],
  },
  {
    name: "remove-character",
    description: "Officers: remove one character",
    ...GUILD_ONLY,
    options: [{ type: STRING, name: "character", description: "Start typing a character name", required: true, autocomplete: true }],
  },
];
