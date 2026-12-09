/** Helpers that keep messages inside Discord's embed limits. */
import { Embed, LIMITS, MessagePayload, truncate } from "./discord";

/** Join lines into blocks of at most `max` characters, never splitting a line (long lines are truncated). */
export function splitLines(lines: string[], max: number = LIMITS.EMBED_DESCRIPTION): string[] {
  const blocks: string[] = [];
  let cur = "";
  for (let line of lines) {
    if (line.length > max) line = truncate(line, max);
    const next = cur ? `${cur}\n${line}` : line;
    if (next.length > max) {
      blocks.push(cur);
      cur = line;
    } else {
      cur = next;
    }
  }
  if (cur) blocks.push(cur);
  return blocks;
}

export function embedSize(e: Embed): number {
  let n = (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0);
  for (const f of e.fields ?? []) n += f.name.length + f.value.length;
  return n;
}

/**
 * Turn a titled list of lines into one or more embeds (each description <= 4096).
 * Continuation embeds get "(cont.)" in the title.
 */
export function linesToEmbeds(title: string, lines: string[], color?: number, maxDesc: number = LIMITS.EMBED_DESCRIPTION): Embed[] {
  const blocks = splitLines(lines.length ? lines : ["—"], maxDesc);
  return blocks.map((description, i) => ({
    title: truncate(i === 0 ? title : `${title} (cont.)`, LIMITS.EMBED_TITLE),
    description,
    ...(color !== undefined ? { color } : {}),
  }));
}

/** Pack embeds into as few messages as possible: <= 10 embeds and <= 6000 chars each. */
export function packEmbeds(embeds: Embed[], maxTotal: number = LIMITS.EMBED_TOTAL, maxPerMessage: number = LIMITS.EMBEDS_PER_MESSAGE): MessagePayload[] {
  const messages: MessagePayload[] = [];
  let cur: Embed[] = [];
  let size = 0;
  for (const e of embeds) {
    const s = embedSize(e);
    if (s > maxTotal) throw new Error(`single embed of ${s} chars exceeds ${maxTotal}`);
    if (cur.length && (cur.length >= maxPerMessage || size + s > maxTotal)) {
      messages.push({ embeds: cur });
      cur = [];
      size = 0;
    }
    cur.push(e);
    size += s;
  }
  if (cur.length) messages.push({ embeds: cur });
  return messages;
}

/** Check a payload against Discord's limits; returns a list of problems (empty = OK). */
export function validatePayload(p: MessagePayload): string[] {
  const problems: string[] = [];
  if ((p.content?.length ?? 0) > LIMITS.CONTENT) problems.push("content > 2000");
  const embeds = p.embeds ?? [];
  if (embeds.length > LIMITS.EMBEDS_PER_MESSAGE) problems.push("more than 10 embeds");
  let total = 0;
  for (const e of embeds) {
    if ((e.description?.length ?? 0) > LIMITS.EMBED_DESCRIPTION) problems.push("embed description > 4096");
    if ((e.title?.length ?? 0) > LIMITS.EMBED_TITLE) problems.push("embed title > 256");
    if ((e.fields?.length ?? 0) > LIMITS.EMBED_FIELDS) problems.push("more than 25 fields");
    for (const f of e.fields ?? []) if (f.value.length > LIMITS.FIELD_VALUE) problems.push(`field ${f.name} > 1024`);
    total += embedSize(e);
  }
  if (total > LIMITS.EMBED_TOTAL) problems.push(`embeds total ${total} > 6000`);
  const rows = (p.components ?? []) as { components?: { options?: unknown[]; custom_id?: string }[] }[];
  if (rows.length > LIMITS.ACTION_ROWS) problems.push("more than 5 action rows");
  for (const r of rows) {
    for (const c of r.components ?? []) {
      if ((c.options?.length ?? 0) > LIMITS.SELECT_OPTIONS) problems.push(`select ${c.custom_id} > 25 options`);
      if ((c.custom_id?.length ?? 0) > LIMITS.CUSTOM_ID) problems.push(`custom_id ${c.custom_id} > 100`);
    }
  }
  return problems;
}
