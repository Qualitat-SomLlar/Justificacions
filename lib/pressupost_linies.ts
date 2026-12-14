import { LiniaPressupost } from "./types";

const cents = (n: number) => Math.round((n || 0) * 100);

export interface ComparativaLinia {
  linia: LiniaPressupost;
  /** Imputed to the project in the app, in the partides of the line */
  imputat: number;
  /** Justified outside the app (typed in by hand) */
  altres: number;
  total: number;
  /** total − pressupost: negative = still to justify, positive = over the budget */
  desviacio: number;
  /** Executed percentage (null without budget) */
  pct: number | null;
  /** Partides of the line already counted in an earlier line (not counted again) */
  partidesRepetides: string[];
}

export interface ComparativaPressupost {
  files: ComparativaLinia[];
  /** Imputed partides that no line covers */
  senseLinia: { partida_id: string; imputat: number }[];
  pressupost: number;
  imputat: number;
  altres: number;
  total: number;
  desviacio: number;
}

/**
 * Compares the budget committed with the funder, by category, with what is imputed to the project.
 * A partida counts only in the first line that lists it, so nothing is counted twice.
 * imputatPerPartida: amount imputed to the project in each partida (partida_id -> €).
 */
export function comparativaPressupost(linies: LiniaPressupost[], imputatPerPartida: Map<string, number>): ComparativaPressupost {
  const usades = new Set<string>();
  const files: ComparativaLinia[] = linies.map(linia => {
    let imputatCents = 0;
    const partidesRepetides: string[] = [];
    for (const p of linia.partides) {
      if (usades.has(p)) {
        partidesRepetides.push(p);
        continue;
      }
      usades.add(p);
      imputatCents += cents(imputatPerPartida.get(p) || 0);
    }
    const altresCents = cents(linia.import_altres || 0);
    const totalCents = imputatCents + altresCents;
    const pressupostCents = cents(linia.pressupost);
    return {
      linia,
      imputat: imputatCents / 100,
      altres: altresCents / 100,
      total: totalCents / 100,
      desviacio: (totalCents - pressupostCents) / 100,
      pct: pressupostCents !== 0 ? Math.round((totalCents / pressupostCents) * 10000) / 100 : null,
      partidesRepetides,
    };
  });
  const senseLinia = Array.from(imputatPerPartida.entries())
    .filter(([p, v]) => !usades.has(p) && cents(v) !== 0)
    .map(([partida_id, imputat]) => ({ partida_id, imputat: cents(imputat) / 100 }))
    .sort((a, b) => a.partida_id.localeCompare(b.partida_id));
  const sum = (f: (x: ComparativaLinia) => number) => files.reduce((s, x) => s + cents(f(x)), 0) / 100;
  const pressupost = sum(x => x.linia.pressupost);
  const total = sum(x => x.total);
  return {
    files,
    senseLinia,
    pressupost,
    imputat: sum(x => x.imputat),
    altres: sum(x => x.altres),
    total,
    desviacio: (cents(total) - cents(pressupost)) / 100,
  };
}

/** Lines ready to save: trimmed names, unique ids, rounded amounts, no unnamed lines. */
export function netejaLinies(linies: LiniaPressupost[]): LiniaPressupost[] {
  const used = new Set<string>();
  const result: LiniaPressupost[] = [];
  for (const l of linies) {
    const nom = l.nom.trim();
    if (!nom) continue;
    let id = l.id || `l${result.length + 1}`;
    while (used.has(id)) id = `${id}_`;
    used.add(id);
    const neta: LiniaPressupost = {
      id,
      nom,
      pressupost: Math.round((Number(l.pressupost) || 0) * 100) / 100,
      partides: Array.from(new Set(l.partides)).sort(),
    };
    if (l.grup?.trim()) neta.grup = l.grup.trim();
    if (l.altres_fonts) neta.altres_fonts = true;
    if (l.import_altres) neta.import_altres = Math.round(Number(l.import_altres) * 100) / 100;
    result.push(neta);
  }
  return result;
}

/** Parses an amount typed in Catalan (1.234,56) or plain (1234.56) format; NaN when it is not a number. */
export function parseImport(text: string): number {
  const t = text.trim().replace(/\s|€/g, "");
  if (!t) return 0;
  // Comma = Catalan decimal; dots alone in groups of three (2.000) are thousands separators
  const normalized = t.includes(",") || /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : NaN;
}
