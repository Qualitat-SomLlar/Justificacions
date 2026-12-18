import { Despesa, Imputacio } from "./types";

/** JSON with sorted keys: Firestore returns fields in alphabetical order, the app doesn't. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter(k => obj[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** Marks a field removed from an item (translated to deleteField() when writing to Firestore). */
export const FIELD_DELETED = Symbol("FIELD_DELETED");

export interface ItemChanges<T> {
  /** Items that didn't exist: written whole */
  created: T[];
  /** Existing items: only the fields that changed (FIELD_DELETED for removed ones) */
  updated: { key: string; fields: Record<string, unknown> }[];
  deleted: string[];
}

/**
 * What changed between two versions of a list, field by field. Writing only the changed fields
 * means two users editing different fields of the same item don't overwrite each other.
 */
export function diffItems<T extends object>(prev: T[], next: T[], key: (item: T) => string): ItemChanges<T> {
  const prevMap = new Map<string, T>();
  for (const item of prev) prevMap.set(key(item), item);
  const nextMap = new Map<string, T>();
  for (const item of next) nextMap.set(key(item), item);

  const created: T[] = [];
  const updated: { key: string; fields: Record<string, unknown> }[] = [];
  for (const [k, item] of nextMap.entries()) {
    const before = prevMap.get(k);
    if (before === undefined) {
      created.push(item);
      continue;
    }
    if (before === item) continue;
    const a = before as Record<string, unknown>;
    const b = item as Record<string, unknown>;
    const fields: Record<string, unknown> = {};
    for (const f of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (b[f] === undefined) {
        if (a[f] !== undefined) fields[f] = FIELD_DELETED;
      } else if (stableStringify(a[f]) !== stableStringify(b[f])) {
        fields[f] = b[f];
      }
    }
    if (Object.keys(fields).length > 0) updated.push({ key: k, fields });
  }
  const deleted: string[] = [];
  for (const k of prevMap.keys()) {
    if (!nextMap.has(k)) deleted.push(k);
  }
  return { created, updated, deleted };
}

export function hasChanges(c: ItemChanges<unknown>): boolean {
  return c.created.length > 0 || c.updated.length > 0 || c.deleted.length > 0;
}

/** FNV-1a: stable shard number for an item key */
export function shardOf(key: string, shards: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % shards;
}

/** Map keys can't be empty or look like "__x__"; "/" and "." are encoded to keep them readable. */
export function itemKey(raw: string): string {
  const encoded = encodeURIComponent(raw).replace(/\./g, "%2E");
  if (encoded === "" || /^__.*__$/.test(encoded)) return `id_${encoded}`;
  return encoded;
}

/**
 * Migration source for one list: the copy of this browser if it has one, otherwise the cloud copy.
 * Not a union: a union would bring back items deleted in one of the two copies.
 */
export function pickMigrationSource<T>(remote: T[] | null, local: T[] | null): { items: T[]; source: "núvol" | "aquest navegador" | "cap" } {
  if (local && local.length > 0) return { items: local, source: "aquest navegador" };
  if (remote && remote.length > 0) return { items: remote, source: "núvol" };
  return { items: [], source: "cap" };
}

/** Items that exist only in `other` (shown to the user before migrating, not migrated). */
export function countMissing<T>(base: T[], other: T[] | null, key: (item: T) => string): number {
  if (!other) return 0;
  const keys = new Set(base.map(key));
  return other.filter(item => !keys.has(key(item))).length;
}

/** Percentage in whole hundredths (100% -> 10000), to compare without floating point errors. */
export function percentCents(percent: number): number {
  return Math.round(percent * 100);
}

export function estatFromPercent(totalPercent: number): Despesa["estat"] {
  const cents = percentCents(totalPercent);
  if (cents > 10000) return "excedida";
  if (cents === 10000) return "completada";
  if (cents > 0) return "parcial";
  return "pendent";
}

/**
 * Amount of an invoice that is imputed to projects: the cost total (base + IVA). The IRPF
 * withheld is part of the cost the entity bears, so it is not subtracted (the total factura,
 * base + IVA - IRPF, is only what the supplier is paid).
 */
export function importImputable(d: { cost_total: number }): number {
  return d.cost_total || 0;
}

type AmbNoSubvencionable = {
  cost_total: number;
  import_total?: number;
  percentatge_total?: number;
  no_subvencionable?: { percentatge: number };
};

/** % of the invoice marked as not eligible (0 when none). */
export function pctNoSubvencionable(d: { cost_total?: number; no_subvencionable?: { percentatge: number } }): number {
  return d.no_subvencionable?.percentatge || 0;
}

/**
 * € of the invoice marked as not eligible. When projects + not eligible add up to 100%, it is what
 * the projects leave, so the invoice closes to the cent.
 */
export function importNoSubvencionable(d: AmbNoSubvencionable): number {
  const pct = pctNoSubvencionable(d);
  if (!pct) return 0;
  const cost = importImputable(d);
  if (percentCents((d.percentatge_total || 0) + pct) === 10000) return Math.round((cost - (d.import_total || 0)) * 100) / 100;
  return Math.round(cost * pct) / 100;
}

/**
 * Amount of an invoice still to justify, the same in every screen and in the Excel export.
 * What is marked as not eligible is not pending. Excesses don't offset other invoices; credit
 * notes (negative totals) keep their sign.
 */
export function disponibleOf(d: AmbNoSubvencionable & { import_total: number }): number {
  const base = importImputable(d);
  const rest = base - (d.import_total || 0) - importNoSubvencionable(d);
  return base >= 0 ? Math.max(0, rest) : Math.min(0, rest);
}

/**
 * Splits parsed invoices by fiscal year: only those of the active exercici are imported (the
 * rest would end up in the wrong bucket). Invoices without a date count as the active exercici,
 * because their any_fiscal is just the current year by default.
 */
export function splitByExercici<T extends { any_fiscal: number; data_emissio: string }>(
  items: T[],
  exercici: number
): { kept: T[]; skipped: T[] } {
  const kept: T[] = [];
  const skipped: T[] = [];
  for (const item of items) {
    if (!item.data_emissio || item.any_fiscal === exercici) kept.push(item);
    else skipped.push(item);
  }
  return { kept, skipped };
}

/** Merge of some items into one shard document. */
export interface ShardWrite {
  bucket: string;
  shard: number;
  items: Record<string, unknown>;
}

export interface BatchLimits {
  /** Documents per batch (Firestore: 500) */
  maxDocs: number;
  /** Items per batch: every field of an item in the map is an index entry */
  maxItems: number;
  /** Approximate bytes per batch (Firestore request limit: 10 MiB) */
  maxBytes: number;
}

// An import of thousands of invoices in one batch is refused ("Transaction too big"): every
// field of every item counts towards the transaction, not only the number of documents.
export const DEFAULT_BATCH_LIMITS: BatchLimits = { maxDocs: 450, maxItems: 150, maxBytes: 1_000_000 };

function approxSize(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 16;
  } catch {
    return 16;
  }
}

/**
 * Splits shard merges into batches within the limits. A shard with many items is split across
 * several batches (merges of different item keys of the same document don't interfere).
 * Small changes still fit in a single, atomic batch.
 */
export function splitShardWrites(writes: ShardWrite[], limits: BatchLimits = DEFAULT_BATCH_LIMITS): ShardWrite[][] {
  const batches: ShardWrite[][] = [];
  let current = new Map<string, ShardWrite>();
  let items = 0;
  let bytes = 0;
  const flush = () => {
    if (current.size > 0) batches.push(Array.from(current.values()));
    current = new Map();
    items = 0;
    bytes = 0;
  };
  for (const w of writes) {
    const id = `${w.bucket}/${w.shard}`;
    for (const [k, v] of Object.entries(w.items)) {
      const size = k.length + approxSize(v);
      const newDoc = !current.has(id);
      if (items > 0 && (items + 1 > limits.maxItems || bytes + size > limits.maxBytes || (newDoc && current.size + 1 > limits.maxDocs))) {
        flush();
      }
      if (!current.has(id)) current.set(id, { bucket: w.bucket, shard: w.shard, items: {} });
      current.get(id)!.items[k] = v;
      items++;
      bytes += size;
    }
  }
  flush();
  return batches;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
