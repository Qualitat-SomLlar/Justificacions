import { Despesa, Imputacio, Projecte } from "./types";
import { round2 } from "./imputacions";
import { importImputable } from "./sync_utils";

/** Projects whose justification has been submitted: the amounts imputed to them can't change. */
export const idsPresentats = (projectes: Projecte[]): Set<string> =>
  new Set(projectes.filter(p => p.justificacio_presentada).map(p => p.id));

const quantia = (i: Imputacio | undefined) => ({ pct: i?.percentatge || 0, imp: i?.import || 0 });

/**
 * Submitted projects whose imputed amounts or percentages differ between two versions of the
 * imputations (added, changed or removed lines). Notes, dates and reviews are not amounts.
 */
export function presentatsAfectats(prev: Imputacio[], next: Imputacio[], presentats: Set<string>): string[] {
  if (presentats.size === 0 || prev === next) return [];
  const de = (list: Imputacio[]) => new Map(list.filter(i => presentats.has(i.projecte_id)).map(i => [i.id, i]));
  const abans = de(prev);
  const ara = de(next);
  const afectats = new Set<string>();
  for (const id of new Set([...abans.keys(), ...ara.keys()])) {
    const a = quantia(abans.get(id));
    const b = quantia(ara.get(id));
    if (Math.abs(a.imp - b.imp) > 0.005 || Math.abs(a.pct - b.pct) > 0.0001) {
      afectats.add((ara.get(id) || abans.get(id))!.projecte_id);
    }
  }
  return Array.from(afectats);
}

/**
 * Amount the percentage of an imputation would give with the current cost of the invoice, when it
 * is not the amount saved (A3 changed an invoice of a submitted project, whose amounts stay as
 * submitted). Null when they match; the margin leaves out the cents of rounded percentages.
 */
export function importActualitzat(imp: Pick<Imputacio, "percentatge" | "import">, d: Pick<Despesa, "cost_total">): number | null {
  const esperat = round2((imp.percentatge / 100) * importImputable(d));
  return Math.abs(esperat - imp.import) > 0.05 ? esperat : null;
}
