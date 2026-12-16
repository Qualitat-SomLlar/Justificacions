import { Despesa, Imputacio, Partida, Projecte } from "./types";
import { Periode, isOutsidePeriode, parsePeriode } from "./periode";
import { Execucio, execucioOf } from "./pressupost";
import { findTotalsFactura } from "./factures";
import { importActualitzat } from "./presentada";

export interface InformeFila {
  imputacio_id: string;
  despesa: Despesa;
  /** Exercici the invoice is in (it may not be the one of the report) */
  exercici: number;
  /** Total of the whole invoice, when the despesa is only a part of it too */
  total_factura: number;
  /** The despesa is one part of an invoice split in several */
  repartida: boolean;
  partida_id: string;
  partida_nom: string;
  percentatge: number;
  import: number;
  observacions: string;
  /** The invoice date is outside the project's period */
  foraPeriode: boolean;
  /** Outside the period, but someone has checked it */
  foraPeriodeRevisat: boolean;
  /** Amount the percentage would give with the current cost, when it is not the one imputed */
  importActualitzat: number | null;
}

export interface InformePartida {
  partida_id: string;
  partida_nom: string;
  count: number;
  total: number;
}

export interface InformeProjecte {
  projecte: Projecte;
  periode: Periode | null;
  files: InformeFila[];
  perPartida: InformePartida[];
  total: number;
  /** Invoices outside the period; pendents: those nobody has reviewed */
  foraPeriode: { count: number; total: number; pendents: number };
  /** Invoices of another exercici linked to the project */
  altresExercicis: { count: number; total: number };
  execucio: Execucio;
}

const cents = (n: number) => Math.round(n * 100);
const SENSE_PARTIDA = "SENSE_CORRESPONDENCIA";

/** Invoices and imputations of one exercici. */
export interface DadesInforme {
  exercici: number;
  despeses: Despesa[];
  imputacions: Imputacio[];
}

/**
 * Exercici in whose report the invoices of `exercici` count for a project: their own when it is one
 * of the years of the project's period, otherwise the closest one (the audit of a 2026 project,
 * invoiced in 2027, belongs to the 2026 report). So each invoice is in one report of the project's
 * years, and a project of several years doesn't mix them.
 */
export function exerciciInforme(periode: Periode | null, exercici: number): number {
  if (!periode) return exercici;
  return Math.min(Math.max(exercici, Number(periode.from.slice(0, 4))), Number(periode.to.slice(0, 4)));
}

/** The review of an imputation still stands: same invoice date and same period as when it was made. */
export function foraPeriodeRevisat(imp: Imputacio, despesa: Despesa, projecte: Projecte): boolean {
  const r = imp.fora_periode_revisat;
  return !!r && r.data_emissio === despesa.data_emissio && r.dates_text === projecte.dates_text;
}

function filesOf(
  projecte: Projecte,
  periode: Periode | null,
  { exercici, despeses, imputacions }: DadesInforme,
  partidesById: Map<string, Partida>
): InformeFila[] {
  const despesesById = new Map(despeses.map(d => [d.id, d]));
  const totals = findTotalsFactura(despeses);
  const files: InformeFila[] = [];
  for (const imp of imputacions) {
    if (imp.projecte_id !== projecte.id) continue;
    if (!(imp.percentatge > 0 || imp.import !== 0)) continue;
    const despesa = despesesById.get(imp.despesa_id);
    if (!despesa) continue;
    const partida_id = despesa.partida_id || SENSE_PARTIDA;
    const foraPeriode = isOutsidePeriode(despesa.data_emissio, periode);
    files.push({
      imputacio_id: imp.id,
      despesa,
      exercici,
      total_factura: totals.get(despesa.id) ?? despesa.total_factura,
      repartida: totals.has(despesa.id),
      partida_id,
      partida_nom: partidesById.get(partida_id)?.nom || partida_id,
      percentatge: imp.percentatge,
      import: imp.import,
      observacions: imp.observacions || "",
      foraPeriode,
      foraPeriodeRevisat: foraPeriode && foraPeriodeRevisat(imp, despesa, projecte),
      importActualitzat: importActualitzat(imp, despesa),
    });
  }
  return files;
}

/**
 * Everything the justification report of one project needs, from the imputations of the exercici
 * and the invoices of other exercicis that belong to this report (see exerciciInforme).
 */
export function buildInformeProjecte(
  projecte: Projecte,
  despeses: Despesa[],
  imputacions: Imputacio[],
  partides: Partida[],
  exercici: number = 0,
  altres: DadesInforme[] = []
): InformeProjecte {
  const periode = parsePeriode(projecte.dates_text);
  const partidesById = new Map(partides.map(p => [p.id, p]));
  const files = [
    { exercici, despeses, imputacions },
    ...altres.filter(a => a.exercici !== exercici && exerciciInforme(periode, a.exercici) === exercici),
  ]
    .flatMap(dades => filesOf(projecte, periode, dades, partidesById))
    .sort(
      (a, b) =>
        (a.despesa.data_emissio || "").localeCompare(b.despesa.data_emissio || "") ||
        a.despesa.ndoc_a3.localeCompare(b.despesa.ndoc_a3)
    );

  const byPartida = new Map<string, { partida_nom: string; count: number; cents: number }>();
  let totalCents = 0;
  let foraCount = 0;
  let foraCents = 0;
  let foraPendents = 0;
  const daltres = files.filter(f => f.exercici !== exercici);
  for (const f of files) {
    const c = cents(f.import);
    totalCents += c;
    const entry = byPartida.get(f.partida_id) || { partida_nom: f.partida_nom, count: 0, cents: 0 };
    entry.count++;
    entry.cents += c;
    byPartida.set(f.partida_id, entry);
    if (f.foraPeriode) {
      foraCount++;
      foraCents += c;
      if (!f.foraPeriodeRevisat) foraPendents++;
    }
  }

  const perPartida = Array.from(byPartida.entries())
    .map(([partida_id, e]) => ({ partida_id, partida_nom: e.partida_nom, count: e.count, total: e.cents / 100 }))
    .sort((a, b) => a.partida_id.localeCompare(b.partida_id));

  return {
    projecte,
    periode,
    files,
    perPartida,
    total: totalCents / 100,
    foraPeriode: { count: foraCount, total: foraCents / 100, pendents: foraPendents },
    altresExercicis: { count: daltres.length, total: daltres.reduce((s, f) => s + cents(f.import), 0) / 100 },
    execucio: execucioOf(projecte.pressupost_total, totalCents / 100),
  };
}

export interface ForaPeriodeProjecte {
  projecte: Projecte;
  count: number;
  total: number;
}

/** Projects with imputations of invoices dated outside their period that nobody has reviewed (warnings panel). */
export function foraPeriodePerProjecte(
  projectes: Projecte[],
  despeses: Despesa[],
  imputacions: Imputacio[]
): ForaPeriodeProjecte[] {
  const despesesById = new Map(despeses.map(d => [d.id, d]));
  const result: ForaPeriodeProjecte[] = [];
  for (const projecte of projectes) {
    const periode = parsePeriode(projecte.dates_text);
    if (!periode) continue;
    let count = 0;
    let totalCents = 0;
    for (const imp of imputacions) {
      if (imp.projecte_id !== projecte.id || !(imp.percentatge > 0 || imp.import !== 0)) continue;
      const d = despesesById.get(imp.despesa_id);
      if (d && isOutsidePeriode(d.data_emissio, periode) && !foraPeriodeRevisat(imp, d, projecte)) {
        count++;
        totalCents += cents(imp.import);
      }
    }
    if (count > 0) result.push({ projecte, count, total: totalCents / 100 });
  }
  return result.sort((a, b) => b.count - a.count);
}
