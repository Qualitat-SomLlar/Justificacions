import { cleanStr } from "./parser";
import { Despesa } from "./types";
import { importImputable, percentCents } from "./sync_utils";

/** Largest difference still taken as a cents mismatch (bigger ones are other problems) */
export const MAX_DESQUADRE = 1;
/** Percentage points around 100% taken as «imputed in full» (99.99%, 100.01%... from rounded percentages) */
const MARGE_PCT = 0.5;

/**
 * Cents by which the amounts of an invoice imputed in full differ from its cost total (imputed −
 * cost, signed). Imputed in full is 100% or a rounded percentage close to it (99.99%, 100.01%,
 * 3 × 33.33%...), which is where the cents go missing. 0 when they add up, when the invoice is not
 * imputed in full, or when the difference is more than MAX_DESQUADRE € (not a rounding issue).
 */
export function desquadreOf(d: Pick<Despesa, "cost_total" | "percentatge_total" | "import_total">): number {
  const pct = d.percentatge_total || 0;
  if (Math.abs(percentCents(pct) - 10000) > MARGE_PCT * 100) return 0;
  const diff = Math.round(((d.import_total || 0) - importImputable(d)) * 100) / 100;
  return Math.abs(diff) >= 0.01 && Math.abs(diff) <= MAX_DESQUADRE ? diff : 0;
}

export interface DesquadreDocument {
  /** «Total document» of A3 */
  total_document: number;
  /** What the lines of the document add up to (base + IVA − IRPF of all its despeses) */
  total_linies: number;
  /** total_linies − total_document */
  diferencia: number;
}

/**
 * A3 documents whose lines (base + IVA − IRPF) don't add up to the «Total document» by a few cents.
 * Only despeses imported with the A3 document total count; differences above MAX_DESQUADRE € are
 * left out (lines kept out of the app, such as payroll, not a rounding issue).
 */
export function findDesquadresDocument(
  despeses: Pick<Despesa, "id" | "ndoc_a3" | "total_factura" | "total_document_a3">[]
): Map<string, DesquadreDocument> {
  const groups = new Map<string, typeof despeses>();
  for (const d of despeses) {
    if (!cleanStr(d.ndoc_a3) || !d.total_document_a3) continue;
    const k = cleanStr(d.ndoc_a3);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(d);
  }
  const result = new Map<string, DesquadreDocument>();
  for (const list of groups.values()) {
    const total_document = Math.max(...list.map(d => d.total_document_a3 || 0));
    const total_linies = round2(list.reduce((s, d) => s + (d.total_factura || 0), 0));
    const diferencia = round2(total_linies - total_document);
    if (Math.abs(diferencia) < 0.01 || Math.abs(diferencia) > MAX_DESQUADRE) continue;
    for (const d of list) result.set(d.id, { total_document, total_linies, diferencia });
  }
  return result;
}

export interface FacturaRepartida {
  /** One entry per partida of the invoice, with the cost it carries (several lines of a partida added up) */
  parts: { partida_id: string; cost_total: number; total_factura: number; despeses: number }[];
  /** Whole invoice, all partides together */
  cost_total: number;
  total_factura: number;
}

/** Same A3 document and invoice number (the same grouping the importer uses). */
const facturaKey = (d: Pick<Despesa, "ndoc_a3" | "factura">) => `${cleanStr(d.ndoc_a3)}||${cleanStr(d.factura)}`;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Invoices split across several partides (e.g. an IKEA invoice of 1.000 € with 500 € of parament
 * and 500 € of mobiliari): for each despesa of such an invoice, the whole invoice. Only despeses
 * with an A3 document and an invoice number count: lines without invoice (loan instalments, bank
 * charges) that share an apunte are not one invoice. Despeses of invoices in a single partida are
 * not in the map.
 */
export function findFacturesRepartides(
  despeses: Pick<Despesa, "id" | "ndoc_a3" | "factura" | "partida_id" | "cost_total" | "total_factura">[]
): Map<string, FacturaRepartida> {
  const groups = new Map<string, typeof despeses>();
  for (const d of despeses) {
    if (!cleanStr(d.ndoc_a3) || !cleanStr(d.factura) || cleanStr(d.factura) === "0") continue;
    const k = facturaKey(d);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(d);
  }
  const result = new Map<string, FacturaRepartida>();
  for (const list of groups.values()) {
    const byPartida = new Map<string, FacturaRepartida["parts"][number]>();
    for (const d of list) {
      const part = byPartida.get(d.partida_id) || { partida_id: d.partida_id, cost_total: 0, total_factura: 0, despeses: 0 };
      part.cost_total = round2(part.cost_total + (d.cost_total || 0));
      part.total_factura = round2(part.total_factura + (d.total_factura || 0));
      part.despeses++;
      byPartida.set(d.partida_id, part);
    }
    if (byPartida.size < 2) continue;
    const factura: FacturaRepartida = {
      parts: Array.from(byPartida.values()),
      cost_total: round2(list.reduce((s, d) => s + (d.cost_total || 0), 0)),
      total_factura: round2(list.reduce((s, d) => s + (d.total_factura || 0), 0)),
    };
    for (const d of list) result.set(d.id, factura);
  }
  return result;
}

/**
 * Total of the whole invoice for each despesa of an invoice that the app keeps in several despeses
 * (split across partides, or several lines of one partida). Despeses that are the whole invoice are
 * not in the map: use totalFacturaCompleta.
 */
export function findTotalsFactura(
  despeses: Pick<Despesa, "id" | "ndoc_a3" | "factura" | "total_factura">[]
): Map<string, number> {
  const groups = new Map<string, typeof despeses>();
  for (const d of despeses) {
    if (!cleanStr(d.ndoc_a3) || !cleanStr(d.factura) || cleanStr(d.factura) === "0") continue;
    const k = facturaKey(d);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(d);
  }
  const result = new Map<string, number>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const total = round2(list.reduce((s, d) => s + (d.total_factura || 0), 0));
    for (const d of list) result.set(d.id, total);
  }
  return result;
}

type AjustableDespesa = Pick<Despesa, "id" | "ndoc_a3" | "total_factura" | "total_document_a3" | "iva" | "cost_total" | "ajust_a3">;

/**
 * Adjustments that make the A3 documents with a cents mismatch add up to their «Total document»:
 * the difference goes to the despesa of the document with the largest amount (despesa id -> €).
 * Only documents with at least one of the given despeses are adjusted.
 */
export function planAjustosA3(despeses: AjustableDespesa[], despesaIds: Iterable<string>): Map<string, number> {
  const desquadres = findDesquadresDocument(despeses);
  const docs = new Set<string>();
  const byId = new Map(despeses.map(d => [d.id, d]));
  for (const id of despesaIds) {
    const d = byId.get(id);
    if (d && desquadres.has(id)) docs.add(cleanStr(d.ndoc_a3));
  }
  const result = new Map<string, number>();
  for (const doc of docs) {
    const list = despeses.filter(d => cleanStr(d.ndoc_a3) === doc && desquadres.has(d.id));
    if (list.length === 0) continue;
    const target = list.reduce((a, b) => (Math.abs(b.total_factura || 0) > Math.abs(a.total_factura || 0) ? b : a));
    result.set(target.id, round2(-desquadres.get(target.id)!.diferencia));
  }
  return result;
}

/** The despesa with the adjustment added to its IVA, cost total and invoice total (and kept in ajust_a3). */
export function aplicarAjustA3<T extends Pick<Despesa, "iva" | "cost_total" | "total_factura" | "ajust_a3">>(d: T, ajust: number): T {
  const total = round2((d.ajust_a3 || 0) + ajust);
  const next = { ...d, iva: round2(d.iva + ajust), cost_total: round2(d.cost_total + ajust), total_factura: round2(d.total_factura + ajust) };
  if (total === 0) delete (next as Partial<T>).ajust_a3;
  else next.ajust_a3 = total;
  return next;
}
