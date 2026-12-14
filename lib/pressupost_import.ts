import * as XLSX from "xlsx";
import { LiniaPressupost } from "./types";
import { cleanStr } from "./parser";

/**
 * Import of the budget committed with each funder from the project sheets of the working Excel
 * («Justificacions_a3_Treball»). Each project sheet has a block «SEGUIMENT IMPUTACIÓ DESPESA RESPECTE
 * P. EXTERN» with one row per budget category of the funder: the column «IMPUTACIÓ P. EXTERN» holds
 * the amount committed with the funder and «DESPESA IMPUTADA A LA SUBVENCIÓ» a formula that adds up
 * rows of the sheet that, in turn, add up the project column of the DD_ sheets. Following those
 * formulas gives the partides of each category and the project (the DD_ column) of the sheet.
 */

export interface PressupostFull {
  full: string;
  /** Title of the sheet (cell C2), for the person to recognise it */
  titol: string;
  /** Project columns of the DD_ sheets the categories add up: codi|finançador|àrea */
  columnes: { codi: string; financador: string; area: string }[];
  linies: LiniaPressupost[];
  total: number;
}

export interface FitxerPressupostos {
  fulls: PressupostFull[];
  /** Non-DD sheets without a recognisable budget block */
  fullsSensePressupost: string[];
}

type Cell = { v?: unknown; f?: string };
type Sheet = Record<string, Cell> & { "!ref"?: string };

const round2 = (n: number) => Math.round(n * 100) / 100;
const text = (c: Cell | undefined) => (c && typeof c.v === "string" ? c.v.replace(/\s+/g, " ").trim() : "");
const num = (c: Cell | undefined) => (c && typeof c.v === "number" && Number.isFinite(c.v) ? c.v : null);
const addr = (r: number, c: number) => XLSX.utils.encode_cell({ r, c });

/** References of a formula: same-sheet cells, cells of other sheets, external links and literal numbers. */
export function formulaRefs(formula: string): { local: string[]; remote: { sheet: string; col: number }[]; extern: boolean; literals: boolean } {
  const local: string[] = [];
  const remote: { sheet: string; col: number }[] = [];
  let extern = false;
  // Other sheets: 'Sheet name'!$A$1 or Sheet!A1 (also ranges, of which the first cell is used)
  const remoteRe = /(?:'((?:[^']|'')+)'|((?:\[\d+\])?[A-Za-z_][\w.()]*))!\$?([A-Z]{1,3})\$?\d+/g;
  let rest = formula.replace(remoteRe, (_m, quoted: string | undefined, bare: string | undefined, col: string) => {
    const sheet = (quoted ?? bare ?? "").replace(/''/g, "'");
    if (/^\[\d+\]/.test(sheet)) extern = true;
    else remote.push({ sheet, col: XLSX.utils.decode_col(col) });
    return " ";
  });
  rest = rest.replace(/\$?([A-Z]{1,3})\$?(\d+)/g, (_m, col: string, row: string) => {
    local.push(`${col}${row}`);
    return " ";
  });
  const literals = /(^|[^A-Za-z_])\d+(\.\d+)?/.test(rest.replace(/[A-Z]+\(/g, "("));
  return { local, remote, extern, literals };
}

/** Project column (codi|finançador|àrea) of each percentage column of a DD_ sheet, from its header rows. */
export function projectColumnsOfDD(rows: unknown[][]): Map<number, { codi: string; financador: string; area: string }> {
  const result = new Map<number, { codi: string; financador: string; area: string }>();
  const cellText = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  let projRow = -1;
  let projCol = -1;
  for (let i = 0; i < Math.min(rows.length, 12) && projRow === -1; i++) {
    const c = (rows[i] || []).findIndex(v => cleanStr(v) === "projecte");
    if (c !== -1) { projRow = i; projCol = c; }
  }
  if (projRow < 2) return result;
  const codis = rows[projRow] || [];
  const fins = rows[projRow - 2] || [];
  const areas = rows[projRow - 1] || [];
  const labelCol = (r: unknown[], name: string) => (r || []).findIndex(v => cleanStr(v) === name);
  const finCol = labelCol(fins, "financador");
  const baseCol = finCol !== -1 ? finCol : projCol;
  const areaCol = labelCol(areas, "area");
  const dArea = (areaCol !== -1 ? areaCol : projCol) - baseCol;
  const dProj = projCol - baseCol;
  const lastCol = Math.max(codis.length - dProj, fins.length);
  for (let j = baseCol + 1; j < lastCol; j++) {
    const codi = cellText(codis[j + dProj]);
    if (!codi) continue;
    result.set(j, { codi, financador: cellText(fins[j]), area: cellText(areas[j + dArea]) });
  }
  return result;
}

/** Reads the budget block of one project sheet (null when it has none). */
export function readPressupostFull(
  full: string,
  ws: Sheet,
  ddColumns: (sheet: string, col: number) => { codi: string; financador: string; area: string } | null,
  partidaOfSheet: (sheet: string) => string | null,
  /** Partides of each concept row label (cleanStr), learnt from the sheets that already have formulas */
  conceptes: Map<string, Set<string>> = new Map()
): PressupostFull | null {
  if (!ws["!ref"]) return null;
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const cell = (r: number, c: number) => ws[addr(r, c)] as Cell | undefined;

  // Header row of the block: «IMPUTACIÓ P. EXTERN» (budget) on the same row as «IMPUTACIONS P. INTERN»
  let hr = -1, bc = -1, ic = -1, lc = -1;
  for (let r = range.s.r; r <= range.e.r && hr === -1; r++) {
    for (let c = range.s.c; c <= range.e.c; c++) {
      if (cleanStr(text(cell(r, c))).startsWith("imputaciopextern")) { hr = r; bc = c; break; }
    }
  }
  if (hr === -1) return null;
  for (let c = range.s.c; c <= range.e.c; c++) {
    const t = cleanStr(text(cell(hr, c)));
    if (t.startsWith("despesaimputadaalasubvencio") && ic === -1) ic = c;
    if (t.startsWith("imputacionspintern") && lc === -1) lc = c - 1;
  }
  if (lc < 0) lc = Math.max(range.s.c, bc - 2);

  // Leftmost text of a row before the given column (the label of the row)
  const rowLabel = (r: number, before: number) => {
    for (let c = range.s.c; c < before; c++) {
      const t = text(cell(r, c));
      if (t && !/^[-\d.,%\s]+$/.test(t)) return t;
    }
    return "";
  };

  // Partides and project columns reached from a cell, following the formulas of the sheet
  const columnes = new Map<string, { key: string; codi: string; financador: string; area: string; n: number }>();
  const resolve = (ref: string, seen: Set<string>, out: { partides: Set<string>; extern: boolean }) => {
    if (seen.has(ref) || seen.size > 200) return;
    seen.add(ref);
    const c = ws[ref] as Cell | undefined;
    if (!c?.f) {
      if (typeof c?.v === "number" && c.v !== 0) out.extern = true; // typed-in amount
      // A concept row not linked yet: its partides are the ones the same concept has in other sheets
      const { r } = XLSX.utils.decode_cell(ref);
      if (r < hr) conceptes.get(cleanStr(rowLabel(r, XLSX.utils.decode_cell(ref).c)))?.forEach(p => out.partides.add(p));
      return;
    }
    const refs = formulaRefs(c.f);
    if (refs.extern || refs.literals) out.extern = true;
    for (const rm of refs.remote) {
      const partida = partidaOfSheet(rm.sheet);
      if (partida) {
        out.partides.add(partida);
        const col = ddColumns(rm.sheet, rm.col);
        if (col) {
          const key = `${col.codi}|${col.financador}|${col.area}`;
          const prev = columnes.get(key);
          columnes.set(key, { key, ...col, n: (prev?.n || 0) + 1 });
        }
      } else {
        out.extern = true;
      }
    }
    for (const l of refs.local) resolve(l, seen, out);
  };

  const linies: LiniaPressupost[] = [];
  let grup = "";
  for (let r = hr + 1; r <= range.e.r; r++) {
    const nom = rowLabel(r, bc) || text(cell(r, lc));
    if (!nom) continue;
    if (cleanStr(nom).startsWith("total")) continue;
    const budgetCell = cell(r, bc);
    const imputCell = ic !== -1 ? cell(r, ic) : undefined;
    const pressupost = num(budgetCell);
    if (pressupost === null && !imputCell?.f) {
      grup = nom.replace(/\s*\*+\s*$/, "");
      continue;
    }
    const out = { partides: new Set<string>(), extern: false };
    if (ic !== -1) resolve(addr(r, ic), new Set(), out);
    // Categories without budget and without partides are just the funder's template: nothing to follow
    if ((pressupost ?? 0) === 0 && out.partides.size === 0) continue;
    linies.push({
      id: `l${linies.length + 1}`,
      nom: nom.replace(/\s*\*+\s*$/, "").trim(),
      ...(grup ? { grup } : {}),
      pressupost: round2(pressupost ?? 0),
      partides: Array.from(out.partides).sort(),
      ...(out.extern ? { altres_fonts: true } : {}),
    });
  }
  if (linies.length === 0) return null;
  return {
    full,
    titol: text(cell(1, 2)) || full,
    // Most referenced first: the subsidy's own column, before the co-financing ones
    columnes: Array.from(columnes.values()).sort((a, b) => b.n - a.n).map(({ codi, financador, area }) => ({ codi, financador, area })),
    linies,
    total: round2(linies.reduce((s, l) => s + l.pressupost, 0)),
  };
}

/** Reads the budgets of every project sheet of the working Excel. */
export function readPressupostos(buffer: ArrayBuffer | Uint8Array, partidaIds: string[]): FitxerPressupostos {
  const names = XLSX.read(buffer, { type: "array", bookSheets: true }).SheetNames;
  const ddNames = names.filter(n => /^DD_/i.test(n));
  const others = names.filter(n => !/^DD_/i.test(n));
  const byClean = new Map(partidaIds.map(id => [cleanStr(id), id]));
  const partidaOfSheet = (sheet: string) => (/^DD_/i.test(sheet) ? byClean.get(cleanStr(sheet)) ?? sheet : null);

  // Header rows of the DD_ sheets, to know the project of each column
  const ddWb = XLSX.read(buffer, { type: "array", sheets: ddNames, sheetRows: 12, dense: true });
  const ddCols = new Map<string, Map<number, { codi: string; financador: string; area: string }>>();
  for (const n of ddNames) {
    const ws = ddWb.Sheets[n];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true, range: 0 });
    ddCols.set(cleanStr(n), projectColumnsOfDD(rows));
  }
  // The project sheets add up the amount column, next to the percentage column of the project
  const ddColumns = (sheet: string, col: number) => {
    const m = ddCols.get(cleanStr(sheet));
    return m?.get(col - 1) ?? m?.get(col) ?? null;
  };

  const wb = XLSX.read(buffer, { type: "array", sheets: others, cellFormula: true });
  const conceptes = learnConceptes(others.map(n => wb.Sheets[n] as Sheet | undefined), partidaOfSheet);
  const fulls: PressupostFull[] = [];
  const fullsSensePressupost: string[] = [];
  for (const n of others) {
    const ws = wb.Sheets[n] as Sheet | undefined;
    const p = ws ? readPressupostFull(n, ws, ddColumns, partidaOfSheet, conceptes) : null;
    if (p) fulls.push(p);
    else fullsSensePressupost.push(n);
  }
  return { fulls, fullsSensePressupost };
}

/**
 * Partides of each concept row («Lloguer pisos», «Mobles»...): in the sheets that already link a
 * concept to a DD_ sheet, the label of the row (column B) and the DD_ sheets its formula adds up.
 */
export function learnConceptes(sheets: (Sheet | undefined)[], partidaOfSheet: (sheet: string) => string | null): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const ws of sheets) {
    if (!ws?.["!ref"]) continue;
    const range = XLSX.utils.decode_range(ws["!ref"]);
    for (let r = range.s.r; r <= Math.min(range.e.r, 70); r++) {
      const label = text(ws[addr(r, 1)] as Cell | undefined);
      if (!label) continue;
      for (let c = 2; c <= Math.min(range.e.c, 8); c++) {
        const f = (ws[addr(r, c)] as Cell | undefined)?.f;
        if (!f) continue;
        for (const rm of formulaRefs(f).remote) {
          const partida = partidaOfSheet(rm.sheet);
          if (!partida) continue;
          const key = cleanStr(label);
          if (!result.has(key)) result.set(key, new Set());
          result.get(key)!.add(partida);
        }
      }
    }
  }
  return result;
}
