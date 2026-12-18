import { Periode, parsePeriode } from "./periode";
import type { Despesa, Imputacio, Projecte } from "./types";

/**
 * Period an invoice bills (supplies, insurance...), read from its A3 line description.
 * Both ends included, as yyyy-mm-dd.
 */
export interface PeriodeFacturat {
  desde: string;
  fins: string;
}

/** A billed period longer than this is not taken as one (more likely two unrelated dates). */
const MAX_DIES = 400;

const DATE = String.raw`(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4}|\d{2})`;
// «01-11-25 a 31-01-26», «01-11-25 al 31-01-26», «01/11/2025 - 31/01/2026», «01-11-25-31-01-26»
const RANG_RE = new RegExp(
  String.raw`(?<!\d)${DATE}\s*(?:-|–|\ba\b|\bal\b|\bfins(?: al)?\b|\bhasta(?: el)?\b)?\s*${DATE}(?!\d)`,
  "gi"
);

function toIso(d: string, m: string, y: string): string | null {
  const day = Number(d);
  const month = Number(m);
  const year = y.length === 2 ? 2000 + Number(y) : Number(y);
  if (month < 1 || month > 12 || day < 1 || day > new Date(year, month, 0).getDate()) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 864e5;

/** Days between two dates, both included. */
export function diesPeriode(desde: string, fins: string): number {
  return dayNumber(fins) - dayNumber(desde) + 1;
}

/**
 * Billed period written in the description. An invoice of several lines («... // ...») may bill
 * consecutive periods: the result covers them all. Null when there is no valid range of two dates.
 */
export function extreurePeriodeFacturat(text?: string | null): PeriodeFacturat | null {
  if (!text) return null;
  let desde: string | null = null;
  let fins: string | null = null;
  for (const m of text.matchAll(RANG_RE)) {
    const a = toIso(m[1], m[2], m[3]);
    const b = toIso(m[4], m[5], m[6]);
    if (!a || !b || b < a || diesPeriode(a, b) > MAX_DIES) continue;
    if (!desde || a < desde) desde = a;
    if (!fins || b > fins) fins = b;
  }
  if (!desde || !fins || diesPeriode(desde, fins) > MAX_DIES) return null;
  return { desde, fins };
}

export interface SuggerimentPeriode {
  periode: PeriodeFacturat;
  diesTotal: number;
  diesDins: number;
  /** % of the billed period inside the project's period (4 decimals) */
  pctDins: number;
}

/**
 * Share of the billed period that falls inside the project's justification period. Null when one of
 * the two periods is unknown or the invoice is entirely inside (nothing to suggest).
 */
export function suggerimentPeriode(periodeFacturat: PeriodeFacturat | null, periodeProjecte: Periode | null): SuggerimentPeriode | null {
  if (!periodeFacturat || !periodeProjecte) return null;
  const diesTotal = diesPeriode(periodeFacturat.desde, periodeFacturat.fins);
  const ini = periodeFacturat.desde > periodeProjecte.from ? periodeFacturat.desde : periodeProjecte.from;
  const fi = periodeFacturat.fins < periodeProjecte.to ? periodeFacturat.fins : periodeProjecte.to;
  const diesDins = fi >= ini ? diesPeriode(ini, fi) : 0;
  if (diesDins >= diesTotal) return null;
  return { periode: periodeFacturat, diesTotal, diesDins, pctDins: Math.round((diesDins / diesTotal) * 1000000) / 10000 };
}

/** The billed-period suggestion of the invoice was reviewed for the period it has now. */
export function periodeFacturatRevisat(d: Pick<Despesa, "periode_facturat_revisat">, periode: PeriodeFacturat | null): boolean {
  const r = d.periode_facturat_revisat;
  return !!r && !!periode && r.desde === periode.desde && r.fins === periode.fins;
}

/**
 * Projects the invoice is imputed to whose period leaves part of the billed period out, while
 * nobody has reviewed the suggestion yet.
 */
export function suggerimentsPendents(
  d: Pick<Despesa, "id" | "descripcio_linia" | "periode_facturat_revisat">,
  imputacions: Imputacio[],
  projectesById: Map<string, Projecte>
): { projecte: Projecte; suggeriment: SuggerimentPeriode }[] {
  const periode = extreurePeriodeFacturat(d.descripcio_linia);
  if (!periode || periodeFacturatRevisat(d, periode)) return [];
  const result: { projecte: Projecte; suggeriment: SuggerimentPeriode }[] = [];
  for (const imp of imputacions) {
    if (imp.despesa_id !== d.id || !(imp.percentatge > 0)) continue;
    const projecte = projectesById.get(imp.projecte_id);
    const suggeriment = projecte ? suggerimentPeriode(periode, parsePeriode(projecte.dates_text)) : null;
    if (projecte && suggeriment) result.push({ projecte, suggeriment });
  }
  return result;
}
