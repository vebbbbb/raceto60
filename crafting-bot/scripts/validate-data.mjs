#!/usr/bin/env node
// Checks data/recipes.json and data/bis-enchants.json before you deploy.
// Usage: npm run validate-data      (add --unverified to list everything still flagged)
import { readFileSync } from "node:fs";

const recipes = JSON.parse(readFileSync(new URL("../data/recipes.json", import.meta.url)));
const bis = JSON.parse(readFileSync(new URL("../data/bis-enchants.json", import.meta.url)));
const SLOTS = ["Head", "Shoulder", "Necklace", "Back", "Chest", "Wrist", "Hands", "Legs", "Feet", "Main Hand", "Off Hand", "Two-Hand", "Shield", "Off-Hand Item", "Ranged"];
const errors = [];
const unverified = [];
const ids = new Map();

for (const [prof, def] of Object.entries(recipes)) {
  if (prof.startsWith("_")) continue;
  if (!def || typeof def.categories !== "object") { errors.push(`${prof}: missing "categories"`); continue; }
  if (prof.length > 90) errors.push(`${prof}: profession name too long`);
  for (const [cat, list] of Object.entries(def.categories)) {
    if (!Array.isArray(list) || !list.length) { errors.push(`${prof} / ${cat}: must be a non-empty list`); continue; }
    for (const r of list) {
      const where = `${prof} / ${cat} / ${r.name ?? r.id}`;
      if (!r.id || !/^[a-z0-9-]{1,60}$/.test(r.id)) errors.push(`${where}: id must be 1-60 chars of a-z, 0-9, -`);
      if (ids.has(r.id)) errors.push(`${where}: duplicate id ${r.id} (also in ${ids.get(r.id)})`);
      ids.set(r.id, where);
      if (!r.name || r.name.length > 100) errors.push(`${where}: name missing or > 100 chars`);
      if (!Array.isArray(r.mats)) errors.push(`${where}: mats must be a list (can be empty)`);
      for (const m of r.mats ?? []) if (!m.name || !(m.qty > 0)) errors.push(`${where}: bad mat ${JSON.stringify(m)}`);
      if (typeof r.source !== "string") errors.push(`${where}: source must be text`);
      if (r.unverified) unverified.push(`recipe  ${where}`);
    }
  }
}

for (const [cls, specs] of Object.entries(bis)) {
  if (cls.startsWith("_")) continue;
  for (const [spec, slots] of Object.entries(specs)) {
    if (spec.startsWith("_")) continue;
    const entries = Object.entries(slots).filter(([s]) => !s.startsWith("_"));
    if (entries.length > 25) errors.push(`${cls} ${spec}: more than 25 slots`);
    if (slots._unverified) unverified.push(`bis     ${cls} / ${spec}`);
    for (const [slot, e] of entries) {
      const where = `${cls} / ${spec} / ${slot}`;
      if (!SLOTS.includes(slot)) errors.push(`${where}: unknown slot (use one of: ${SLOTS.join(", ")})`);
      if (!e || !e.name) { errors.push(`${where}: missing name`); continue; }
      if (e.recipeId !== null && e.recipeId !== undefined && !ids.has(e.recipeId)) errors.push(`${where}: recipeId ${e.recipeId} not found in recipes.json`);
      if (e.unverified) unverified.push(`bis     ${where}`);
    }
  }
}

if (process.argv.includes("--unverified")) {
  console.log(`Still unverified (${unverified.length}):`);
  for (const u of unverified) console.log("  " + u);
}
if (errors.length) {
  console.error(`❌ ${errors.length} problem(s):`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log(`✅ Data OK: ${ids.size} recipes, ${unverified.length} entries still marked unverified.`);
