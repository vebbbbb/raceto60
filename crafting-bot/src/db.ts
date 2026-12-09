/** All D1 access in one place. */

export interface Character {
  id: number;
  user_id: string;
  owner_name: string;
  name: string;
  class: string | null;
  spec: string | null;
}

export interface RequestRow {
  id: number;
  recipe_id: string;
  requester_user_id: string;
  character_id: number | null;
  character_name: string;
  thread_id: string | null;
  message_id: string | null;
  status: "open" | "claimed" | "done" | "cancelled";
  claimed_by: string | null;
}

export interface BoardMessage { board: string; idx: number; channel_id: string; message_id: string; hash: string }

export class Db {
  constructor(private db: D1Database) {}

  // ---------- characters ----------

  async characters(userId: string): Promise<Character[]> {
    const r = await this.db.prepare("SELECT * FROM characters WHERE user_id = ? ORDER BY id").bind(userId).all<Character>();
    return r.results;
  }

  async allCharacters(): Promise<Character[]> {
    return (await this.db.prepare("SELECT * FROM characters ORDER BY name COLLATE NOCASE").all<Character>()).results;
  }

  async character(id: number): Promise<Character | null> {
    return await this.db.prepare("SELECT * FROM characters WHERE id = ?").bind(id).first<Character>();
  }

  /** Creates the character, or returns the existing one with that name for this user. */
  async addCharacter(userId: string, ownerName: string, name: string): Promise<Character> {
    await this.db
      .prepare("INSERT OR IGNORE INTO characters (user_id, owner_name, name) VALUES (?, ?, ?)")
      .bind(userId, ownerName, name)
      .run();
    const c = await this.db.prepare("SELECT * FROM characters WHERE user_id = ? AND name = ? COLLATE NOCASE").bind(userId, name).first<Character>();
    if (!c) throw new Error("character insert failed");
    return c;
  }

  async touchOwnerName(userId: string, ownerName: string): Promise<void> {
    await this.db.prepare("UPDATE characters SET owner_name = ? WHERE user_id = ? AND owner_name != ?").bind(ownerName, userId, ownerName).run();
  }

  async deleteCharacter(id: number): Promise<void> {
    await this.db.batch([
      this.db.prepare("DELETE FROM known_recipes WHERE character_id = ?").bind(id),
      this.db.prepare("DELETE FROM bis_have WHERE character_id = ?").bind(id),
      this.db.prepare("DELETE FROM characters WHERE id = ?").bind(id),
    ]);
  }

  async deleteUser(userId: string): Promise<number> {
    const chars = await this.characters(userId);
    for (const c of chars) await this.deleteCharacter(c.id);
    return chars.length;
  }

  // ---------- recipes ----------

  async knownRecipes(characterId: number): Promise<Set<string>> {
    const r = await this.db.prepare("SELECT recipe_id FROM known_recipes WHERE character_id = ?").bind(characterId).all<{ recipe_id: string }>();
    return new Set(r.results.map((x) => x.recipe_id));
  }

  /** Replace the known set within `scope` (the recipes of one select menu) with `selected`. */
  async setKnownWithin(characterId: number, scope: string[], selected: string[]): Promise<void> {
    if (scope.length === 0) return;
    const stmts: D1PreparedStatement[] = [];
    const placeholders = scope.map(() => "?").join(",");
    stmts.push(this.db.prepare(`DELETE FROM known_recipes WHERE character_id = ? AND recipe_id IN (${placeholders})`).bind(characterId, ...scope));
    const allowed = new Set(scope);
    for (const id of selected) {
      if (allowed.has(id)) stmts.push(this.db.prepare("INSERT OR IGNORE INTO known_recipes (character_id, recipe_id) VALUES (?, ?)").bind(characterId, id));
    }
    await this.db.batch(stmts);
  }

  /** recipe_id -> characters who know it (with owner IDs). */
  async craftersByRecipe(): Promise<Map<string, Character[]>> {
    const r = await this.db
      .prepare("SELECT k.recipe_id, c.* FROM known_recipes k JOIN characters c ON c.id = k.character_id ORDER BY c.name COLLATE NOCASE")
      .all<Character & { recipe_id: string }>();
    const map = new Map<string, Character[]>();
    for (const row of r.results) {
      const { recipe_id, ...c } = row;
      let list = map.get(recipe_id);
      if (!list) map.set(recipe_id, (list = []));
      list.push(c);
    }
    return map;
  }

  async craftersOf(recipeId: string): Promise<Character[]> {
    const r = await this.db
      .prepare("SELECT c.* FROM known_recipes k JOIN characters c ON c.id = k.character_id WHERE k.recipe_id = ? ORDER BY c.name COLLATE NOCASE")
      .bind(recipeId)
      .all<Character>();
    return r.results;
  }

  async knownCountsByProfession(characterId: number, recipeProfession: (id: string) => string | undefined): Promise<Map<string, number>> {
    const known = await this.knownRecipes(characterId);
    const counts = new Map<string, number>();
    for (const id of known) {
      const p = recipeProfession(id);
      if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return counts;
  }

  // ---------- BiS ----------

  async setClassSpec(characterId: number, cls: string | null, spec: string | null): Promise<void> {
    await this.db.prepare("UPDATE characters SET class = ?, spec = ? WHERE id = ?").bind(cls, spec, characterId).run();
  }

  async bisHave(characterId: number): Promise<Map<string, string>> {
    const r = await this.db.prepare("SELECT slot, enchant_key FROM bis_have WHERE character_id = ?").bind(characterId).all<{ slot: string; enchant_key: string }>();
    return new Map(r.results.map((x) => [x.slot, x.enchant_key]));
  }

  async allBisHave(): Promise<Map<number, Map<string, string>>> {
    const r = await this.db.prepare("SELECT character_id, slot, enchant_key FROM bis_have").all<{ character_id: number; slot: string; enchant_key: string }>();
    const map = new Map<number, Map<string, string>>();
    for (const x of r.results) {
      let m = map.get(x.character_id);
      if (!m) map.set(x.character_id, (m = new Map()));
      m.set(x.slot, x.enchant_key);
    }
    return map;
  }

  /** Replace all "have" flags of a character. */
  async setBisHave(characterId: number, have: { slot: string; key: string }[]): Promise<void> {
    const stmts = [this.db.prepare("DELETE FROM bis_have WHERE character_id = ?").bind(characterId)];
    for (const h of have) {
      stmts.push(this.db.prepare("INSERT OR REPLACE INTO bis_have (character_id, slot, enchant_key) VALUES (?, ?, ?)").bind(characterId, h.slot, h.key));
    }
    await this.db.batch(stmts);
  }

  async addBisHave(characterId: number, slot: string, key: string): Promise<void> {
    await this.db.prepare("INSERT OR REPLACE INTO bis_have (character_id, slot, enchant_key) VALUES (?, ?, ?)").bind(characterId, slot, key).run();
  }

  // ---------- boards ----------

  async boardMessages(board: string): Promise<BoardMessage[]> {
    return (await this.db.prepare("SELECT * FROM board_messages WHERE board = ? ORDER BY idx").bind(board).all<BoardMessage>()).results;
  }

  async upsertBoardMessage(m: BoardMessage): Promise<void> {
    await this.db
      .prepare("INSERT OR REPLACE INTO board_messages (board, idx, channel_id, message_id, hash) VALUES (?, ?, ?, ?, ?)")
      .bind(m.board, m.idx, m.channel_id, m.message_id, m.hash)
      .run();
  }

  async deleteBoardMessage(board: string, idx: number): Promise<void> {
    await this.db.prepare("DELETE FROM board_messages WHERE board = ? AND idx = ?").bind(board, idx).run();
  }

  async clearBoard(board: string): Promise<void> {
    await this.db.prepare("DELETE FROM board_messages WHERE board = ?").bind(board).run();
  }

  async resetBoardHashes(): Promise<void> {
    await this.db.prepare("UPDATE board_messages SET hash = ''").run();
  }

  // ---------- settings & locks ----------

  async getSetting(key: string): Promise<string | null> {
    return (await this.db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<{ value: string }>())?.value ?? null;
  }

  async setSetting(key: string, value: string): Promise<void> {
    await this.db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").bind(key, value).run();
  }

  async deleteSetting(key: string): Promise<void> {
    await this.db.prepare("DELETE FROM settings WHERE key = ?").bind(key).run();
  }

  /** Try to take a lock for `seconds`. Returns false if someone else holds it. */
  async tryLock(name: string, seconds: number, now = Math.floor(Date.now() / 1000)): Promise<boolean> {
    const r = await this.db
      .prepare("INSERT INTO locks (name, until) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET until = excluded.until WHERE locks.until < ?")
      .bind(name, now + seconds, now)
      .run();
    return (r.meta?.changes ?? 0) > 0;
  }

  async unlock(name: string): Promise<void> {
    await this.db.prepare("DELETE FROM locks WHERE name = ?").bind(name).run();
  }

  // ---------- requests ----------

  async createRequest(r: { recipe_id: string; requester_user_id: string; character_id: number | null; character_name: string }): Promise<number> {
    const row = await this.db
      .prepare("INSERT INTO requests (recipe_id, requester_user_id, character_id, character_name) VALUES (?, ?, ?, ?) RETURNING id")
      .bind(r.recipe_id, r.requester_user_id, r.character_id, r.character_name)
      .first<{ id: number }>();
    if (!row) throw new Error("request insert failed");
    return row.id;
  }

  async request(id: number): Promise<RequestRow | null> {
    return await this.db.prepare("SELECT * FROM requests WHERE id = ?").bind(id).first<RequestRow>();
  }

  async setRequestThread(id: number, threadId: string, messageId: string): Promise<void> {
    await this.db.prepare("UPDATE requests SET thread_id = ?, message_id = ? WHERE id = ?").bind(threadId, messageId, id).run();
  }

  async claimRequest(id: number, userId: string): Promise<boolean> {
    const r = await this.db.prepare("UPDATE requests SET status = 'claimed', claimed_by = ? WHERE id = ? AND status = 'open'").bind(userId, id).run();
    return (r.meta?.changes ?? 0) > 0;
  }

  async closeRequest(id: number, status: "done" | "cancelled"): Promise<boolean> {
    const r = await this.db
      .prepare("UPDATE requests SET status = ?, closed_at = unixepoch() WHERE id = ? AND status IN ('open', 'claimed')")
      .bind(status, id)
      .run();
    return (r.meta?.changes ?? 0) > 0;
  }
}
