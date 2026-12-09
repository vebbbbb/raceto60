/**
 * Loads data/recipes.json and data/bis-enchants.json and builds lookup indexes.
 * Officers edit those JSON files and redeploy; no code changes needed.
 */
import recipesJson from "../data/recipes.json";
import bisJson from "../data/bis-enchants.json";

export interface Mat { name: string; qty: number }
export interface Recipe {
  id: string;
  name: string;
  mats: Mat[];
  source: string;
  wowheadUrl?: string;
  unverified?: boolean;
  note?: string;
}
export interface ProfessionDef { emoji?: string; categories: Record<string, Recipe[]> }
export type RecipesFile = Record<string, ProfessionDef | unknown>;

export interface BisEnchant { name: string; recipeId: string | null; unverified?: boolean; note?: string }
export type BisFile = Record<string, Record<string, Record<string, BisEnchant>> | unknown>;

/** A recipe plus where it lives. */
export interface RecipeInfo extends Recipe { profession: string; category: string; emoji: string }

/** One select menu worth of recipes (<= 25) on the "My professions" screen. */
export interface RecipeChunk { category: string; part: number; parts: number; recipes: RecipeInfo[] }

export const SLOT_ORDER = [
  "Head", "Shoulder", "Necklace", "Back", "Chest", "Wrist", "Hands", "Legs", "Feet",
  "Main Hand", "Off Hand", "Two-Hand", "Shield", "Off-Hand Item", "Ranged",
];

export const CHUNKS_PER_PAGE = 4; // 4 select menus + 1 button row = Discord's 5-row maximum

export class GameData {
  readonly professions: string[] = [];
  readonly emoji = new Map<string, string>();
  readonly recipes = new Map<string, RecipeInfo>();
  readonly byProfession = new Map<string, RecipeInfo[]>();
  readonly chunks = new Map<string, RecipeChunk[]>();
  readonly classes: string[] = [];
  readonly bis = new Map<string, Map<string, { slot: string; enchant: BisEnchant }[]>>();

  constructor(recipes: RecipesFile, bis: BisFile) {
    for (const [prof, raw] of Object.entries(recipes)) {
      if (prof.startsWith("_")) continue;
      const def = raw as ProfessionDef;
      const emoji = def.emoji ?? "🛠️";
      this.professions.push(prof);
      this.emoji.set(prof, emoji);
      const list: RecipeInfo[] = [];
      const chunks: RecipeChunk[] = [];
      for (const [category, items] of Object.entries(def.categories)) {
        const infos = items.map((r) => ({ ...r, profession: prof, category, emoji }));
        for (const info of infos) {
          if (this.recipes.has(info.id)) throw new Error(`duplicate recipe id ${info.id}`);
          this.recipes.set(info.id, info);
          list.push(info);
        }
        const parts = Math.max(1, Math.ceil(infos.length / 25));
        for (let p = 0; p < parts; p++) {
          const slice = infos.slice(p * 25, p * 25 + 25);
          if (slice.length) chunks.push({ category, part: p + 1, parts, recipes: slice });
        }
      }
      this.byProfession.set(prof, list);
      this.chunks.set(prof, chunks);
    }

    for (const [cls, raw] of Object.entries(bis)) {
      if (cls.startsWith("_")) continue;
      this.classes.push(cls);
      const specs = new Map<string, { slot: string; enchant: BisEnchant }[]>();
      for (const [spec, slots] of Object.entries(raw as Record<string, Record<string, BisEnchant>>)) {
        if (spec.startsWith("_")) continue;
        const entries = Object.entries(slots)
          .filter(([slot]) => !slot.startsWith("_"))
          .map(([slot, enchant]) => ({ slot, enchant }));
        entries.sort((a, b) => slotRank(a.slot) - slotRank(b.slot));
        specs.set(spec, entries);
      }
      this.bis.set(cls, specs);
    }
  }

  pages(profession: string): number {
    return Math.max(1, Math.ceil((this.chunks.get(profession)?.length ?? 0) / CHUNKS_PER_PAGE));
  }

  pageChunks(profession: string, page: number): RecipeChunk[] {
    return (this.chunks.get(profession) ?? []).slice(page * CHUNKS_PER_PAGE, page * CHUNKS_PER_PAGE + CHUNKS_PER_PAGE);
  }

  specs(cls: string): string[] {
    return [...(this.bis.get(cls)?.keys() ?? [])];
  }

  bisFor(cls: string | null | undefined, spec: string | null | undefined) {
    if (!cls || !spec) return [];
    return this.bis.get(cls)?.get(spec) ?? [];
  }

  /** Fuzzy search over all tracked recipes for /who and the Find modal. */
  search(query: string, limit = 25): RecipeInfo[] {
    const q = normalize(query);
    const all = [...this.recipes.values()];
    if (!q) return all.slice(0, limit);
    const words = q.split(" ").filter(Boolean);
    const scored: { r: RecipeInfo; score: number }[] = [];
    for (const r of all) {
      const name = normalize(r.name);
      const hay = normalize(`${r.name} ${r.category} ${r.profession}`);
      if (!words.every((w) => hay.includes(w))) continue;
      let score = 0;
      if (name === q) score += 100;
      if (name.startsWith(q)) score += 50;
      if (name.includes(q)) score += 20;
      score -= name.length / 100; // prefer shorter names on ties
      scored.push({ r, score });
    }
    scored.sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name));
    return scored.slice(0, limit).map((s) => s.r);
  }
}

export function enchantKey(e: BisEnchant): string {
  return e.recipeId ?? `name:${e.name}`;
}

export function slotRank(slot: string): number {
  const i = SLOT_ORDER.indexOf(slot);
  return i === -1 ? 99 : i;
}

export function normalize(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

/** "Crusader (Weapon)" style label used on the enchanter board and in lists. */
export function recipeLabel(r: RecipeInfo): string {
  return `${r.name} (${r.category})`;
}

let cached: GameData | null = null;
export function gameData(): GameData {
  return (cached ??= new GameData(recipesJson as RecipesFile, bisJson as BisFile));
}
