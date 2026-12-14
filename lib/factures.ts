import { cleanStr } from "./parser";
import { Despesa } from "./types";
import { importImputable, percentCents } from "./sync_utils";

/**
 * Cents by which the amounts of an invoice imputed at exactly 100% differ from its cost total
 * (imputed - cost, as a signed amount). 0 when they add up, or when the invoice is not at 100%:
 * partial imputations round each amount to the cent, so they can't be checked to the cent.
 */
export function desquadreOf(d: Pick<Despesa, "cost_total" | "percentatge_total" | "import_total">): number {
  if (percentCents(d.percentatge_total || 0) !== 10000) return 0;
  const diff = Math.round(((d.import_total || 0) - importImputable(d)) * 100) / 100;
  return Math.abs(diff) >= 0.01 ? diff : 0;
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
