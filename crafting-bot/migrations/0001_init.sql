-- NAVTOK crafting bot: initial schema

-- One row per character. A Discord member can register several (main + alts).
-- class/spec drive the BiS enchant list for that character.
CREATE TABLE characters (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL,              -- Discord user ID of the owner
  owner_name  TEXT NOT NULL DEFAULT '',   -- Discord display name, refreshed on every use
  name        TEXT NOT NULL,              -- character name
  class       TEXT,
  spec        TEXT,
  created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (user_id, name COLLATE NOCASE)
);
CREATE INDEX characters_user ON characters (user_id);

-- Which tracked recipes (ids from data/recipes.json) a character can craft.
CREATE TABLE known_recipes (
  character_id INTEGER NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  recipe_id    TEXT NOT NULL,
  PRIMARY KEY (character_id, recipe_id)
);
CREATE INDEX known_recipes_recipe ON known_recipes (recipe_id);

-- BiS enchants a character already has, per slot. enchant_key is the recipeId
-- (or the enchant name when it is not an enchanting formula), so a flag survives
-- a spec change only if the new spec wants the same enchant in the same slot.
CREATE TABLE bis_have (
  character_id INTEGER NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  slot         TEXT NOT NULL,
  enchant_key  TEXT NOT NULL,
  PRIMARY KEY (character_id, slot)
);

-- Board messages the bot edits in place. board = 'recipes' | 'enchanter'.
CREATE TABLE board_messages (
  board      TEXT NOT NULL,
  idx        INTEGER NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  hash       TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (board, idx)
);

-- Craft requests (one thread each).
CREATE TABLE requests (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  recipe_id         TEXT NOT NULL,
  requester_user_id TEXT NOT NULL,
  character_id      INTEGER,              -- requester's character, if registered
  character_name    TEXT NOT NULL,
  thread_id         TEXT,
  message_id        TEXT,
  status            TEXT NOT NULL DEFAULT 'open',  -- open | claimed | done | cancelled
  claimed_by        TEXT,
  created_at        INTEGER NOT NULL DEFAULT (unixepoch()),
  closed_at         INTEGER
);

-- Key/value settings (channel IDs, dirty flags).
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Short-lived locks so two board rebuilds never run at the same time.
CREATE TABLE locks (
  name  TEXT PRIMARY KEY,
  until INTEGER NOT NULL
);
