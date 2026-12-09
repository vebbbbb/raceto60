/** Minimal Discord types, constants and a REST client with rate-limit retries. */

export const InteractionType = { PING: 1, APPLICATION_COMMAND: 2, MESSAGE_COMPONENT: 3, AUTOCOMPLETE: 4, MODAL_SUBMIT: 5 } as const;

export const ResponseType = {
  PONG: 1,
  CHANNEL_MESSAGE: 4,
  DEFERRED_CHANNEL_MESSAGE: 5,
  DEFERRED_UPDATE_MESSAGE: 6,
  UPDATE_MESSAGE: 7,
  AUTOCOMPLETE_RESULT: 8,
  MODAL: 9,
} as const;

export const EPHEMERAL = 1 << 6;

export const ComponentType = { ACTION_ROW: 1, BUTTON: 2, STRING_SELECT: 3, TEXT_INPUT: 4 } as const;
export const ButtonStyle = { PRIMARY: 1, SECONDARY: 2, SUCCESS: 3, DANGER: 4, LINK: 5 } as const;

/** Discord hard limits we design around. */
export const LIMITS = {
  SELECT_OPTIONS: 25,
  ACTION_ROWS: 5,
  BUTTONS_PER_ROW: 5,
  OPTION_LABEL: 100,
  OPTION_DESCRIPTION: 100,
  CUSTOM_ID: 100,
  EMBED_DESCRIPTION: 4096,
  EMBED_TITLE: 256,
  EMBED_FIELDS: 25,
  FIELD_VALUE: 1024,
  EMBEDS_PER_MESSAGE: 10,
  EMBED_TOTAL: 6000,
  CONTENT: 2000,
  AUTOCOMPLETE_CHOICES: 25,
  THREAD_NAME: 100,
} as const;

export interface User { id: string; username: string; global_name?: string | null }
export interface Member { user: User; nick?: string | null; roles: string[]; permissions?: string }

export interface Interaction {
  id: string;
  application_id: string;
  type: number;
  token: string;
  guild_id?: string;
  channel_id?: string;
  member?: Member;
  user?: User;
  data?: {
    name?: string;
    custom_id?: string;
    component_type?: number;
    values?: string[];
    options?: CommandOption[];
    components?: { components: { custom_id: string; value: string }[] }[];
    resolved?: unknown;
  };
  message?: { id: string; channel_id: string; flags?: number };
}

export interface CommandOption { name: string; type: number; value?: string | number | boolean; focused?: boolean; options?: CommandOption[] }

export interface Embed {
  title?: string;
  description?: string;
  url?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
}

export interface SelectOption { label: string; value: string; description?: string; emoji?: { name: string }; default?: boolean }

export type Component = Record<string, unknown>;

export interface MessagePayload {
  content?: string;
  embeds?: Embed[];
  components?: Component[];
  flags?: number;
  allowed_mentions?: { parse?: string[]; users?: string[] };
}

export interface InteractionResponse { type: number; data?: unknown }

// ---------- component builders ----------

export function row(...components: Component[]): Component {
  return { type: ComponentType.ACTION_ROW, components };
}

export function button(customId: string, label: string, style: number = ButtonStyle.SECONDARY, opts: { emoji?: string; disabled?: boolean } = {}): Component {
  const b: Component = { type: ComponentType.BUTTON, custom_id: customId, label: truncate(label, 80), style };
  if (opts.emoji) b.emoji = { name: opts.emoji };
  if (opts.disabled) b.disabled = true;
  return b;
}

export function select(customId: string, placeholder: string, options: SelectOption[], opts: { min?: number; max?: number; disabled?: boolean } = {}): Component {
  if (options.length === 0 || options.length > LIMITS.SELECT_OPTIONS) {
    throw new Error(`select ${customId}: ${options.length} options (must be 1..25)`);
  }
  if (customId.length > LIMITS.CUSTOM_ID) throw new Error(`custom_id too long: ${customId}`);
  return {
    type: ComponentType.STRING_SELECT,
    custom_id: customId,
    placeholder: truncate(placeholder, 150),
    options: options.map((o) => ({
      ...o,
      label: truncate(o.label, LIMITS.OPTION_LABEL),
      ...(o.description ? { description: truncate(o.description, LIMITS.OPTION_DESCRIPTION) } : {}),
    })),
    min_values: opts.min ?? 1,
    max_values: Math.min(opts.max ?? 1, options.length),
    ...(opts.disabled ? { disabled: true } : {}),
  };
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + "…";
}

// ---------- REST ----------

const API = "https://discord.com/api/v10";

export class DiscordError extends Error {
  constructor(public status: number, public body: string, public path: string) {
    super(`Discord ${status} on ${path}: ${body.slice(0, 300)}`);
  }
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class Rest {
  constructor(private token: string, private fetchImpl: FetchLike = (i, init) => fetch(i, init)) {}

  async request<T = unknown>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = { "User-Agent": "DiscordBot (navtok-crafting, 1.0)" };
      if (auth) headers.Authorization = `Bot ${this.token}`;
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await this.fetchImpl(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      if (res.status === 429 && attempt < 4) {
        let wait = 1;
        try { wait = Number(((await res.json()) as { retry_after?: number }).retry_after) || 1; } catch { /* keep default */ }
        if (wait > 15) throw new DiscordError(429, `rate limited for ${wait}s`, path);
        await new Promise((r) => setTimeout(r, wait * 1000 + 100));
        continue;
      }
      if (res.status === 204) return undefined as T;
      const text = await res.text();
      if (!res.ok) throw new DiscordError(res.status, text, path);
      return (text ? JSON.parse(text) : undefined) as T;
    }
  }

  postMessage(channelId: string, payload: MessagePayload) {
    return this.request<{ id: string; channel_id: string }>("POST", `/channels/${channelId}/messages`, { allowed_mentions: { parse: [] }, ...payload });
  }
  editMessage(channelId: string, messageId: string, payload: MessagePayload) {
    return this.request("PATCH", `/channels/${channelId}/messages/${messageId}`, { allowed_mentions: { parse: [] }, ...payload });
  }
  deleteMessage(channelId: string, messageId: string) {
    return this.request("DELETE", `/channels/${channelId}/messages/${messageId}`);
  }
  pinMessage(channelId: string, messageId: string) {
    return this.request("PUT", `/channels/${channelId}/pins/${messageId}`);
  }
  createThread(channelId: string, name: string) {
    // type 11 = public thread; 10080 min = archive after a week of inactivity
    return this.request<{ id: string }>("POST", `/channels/${channelId}/threads`, { name: truncate(name, LIMITS.THREAD_NAME), type: 11, auto_archive_duration: 10080 });
  }
  archiveThread(threadId: string) {
    return this.request("PATCH", `/channels/${threadId}`, { archived: true });
  }
  /** Edit the original response of an interaction (works for ephemeral ones too). */
  editOriginal(applicationId: string, token: string, payload: MessagePayload) {
    return this.request("PATCH", `/webhooks/${applicationId}/${token}/messages/@original`, payload, false);
  }
  followUp(applicationId: string, token: string, payload: MessagePayload) {
    return this.request("POST", `/webhooks/${applicationId}/${token}`, payload, false);
  }
}
