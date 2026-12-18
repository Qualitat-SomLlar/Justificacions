import * as XLSX from "xlsx";
import { Despesa, Imputacio, Projecte, Partida, Equivalencia } from "./types";
import { disponibleOf, importNoSubvencionable, pctNoSubvencionable } from "./sync_utils";
import { cleanStr } from "./parser";
import { findTotalsFactura } from "./factures";
import { avuiCa, formatDateCa } from "./periode";

const BASE_HEADERS = [
  "NUM. APUNTE",
  "NDOC_A3",
  "FINANÇADOR",
  "ÀREA",
  "PROJECTE",
  "CODI ANALÍTIC PIS",
  "CODI ANALITIC",
  "COMPTE DESPESA",
  "PIS",
  "DESCRIPCIÓ COMPTE DESPESA a3",
  "DESCRIPCIÓ DESPESA",
  "PROVEÏDOR",
  "CIF",
  "FACTURA",
  "DATA EMISSIÓ FRA",
  "DATA PAG.",
  "DESCRIPCIÓ LÍNIA",
  "ANY",
  "BASE IMPOSABLE",
  "IVA",
  "IRPF",
  "COST TOTAL",
  "TOTAL FACTURA",
  // Whole invoice, when its cost is split across partides or lines (the columns above are only the part of this row)
  "TOTAL FACTURA COMPLETA",
  "TOTAL COBERT",
  "TOTAL DISPONIBLE",
  // Share marked in the app as not chargeable to any project
  "% NO SUBVENCIONABLE",
  "NO SUBVENCIONABLE (€)"
];

/** Columns an equivalence can choose to sort its invoices by in the exported partida sheet */
export const ORDENAR_PER_OPCIONS = ["CODI ANALÍTIC PIS", "PIS", "PROVEÏDOR", "COMPTE DESPESA"] as const;

const compareCells = (a: any, b: any): number => {
  const sa = a == null ? "" : String(a).trim();
  const sb = b == null ? "" : String(b).trim();
  if (sa === "" || sb === "") return sa === sb ? 0 : sa === "" ? 1 : -1; // empty values last
  return sa.localeCompare(sb, "ca", { numeric: true, sensitivity: "base" });
};

/**
 * Sorts the data rows of a partida sheet by the column chosen in the equivalence of each row's account.
 * - No account of the sheet has a column chosen: original order.
 * - All the chosen columns are the same: the whole sheet is sorted by it.
 * - Different columns: rows are grouped by account (in order of appearance) and each group is sorted by its own column.
 * The sort is stable, so ties keep the original order.
 */
function sortRowsByEquivalencia(rows: { compte: string; row: any[] }[], colByCompte: Map<string, number>): any[][] {
  const colOf = (compte: string) => colByCompte.get(cleanStr(compte));
  const cols = new Set(rows.map(r => colOf(r.compte)).filter((c): c is number => c !== undefined));
  if (cols.size === 0) return rows.map(r => r.row);
  if (cols.size === 1) {
    const col = [...cols][0];
    return [...rows].sort((a, b) => compareCells(a.row[col], b.row[col])).map(r => r.row);
  }
  const groupOrder = new Map<string, number>();
  rows.forEach(r => {
    const key = cleanStr(r.compte);
    if (!groupOrder.has(key)) groupOrder.set(key, groupOrder.size);
  });
  return [...rows]
    .sort((a, b) => {
      const ga = groupOrder.get(cleanStr(a.compte))!;
      const gb = groupOrder.get(cleanStr(b.compte))!;
      if (ga !== gb) return ga - gb;
      const col = colOf(a.compte);
      return col === undefined ? 0 : compareCells(a.row[col], b.row[col]);
    })
    .map(r => r.row);
}

// Excel sheet names: max 31 chars, no : \ / ? * [ ] and unique (case-insensitive)
function uniqueSheetName(raw: string, used: Set<string>): string {
  const base = (raw.replace(/[:\\/?*\[\]]/g, "_").trim() || "Partida").slice(0, 31);
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) {
    const suffix = ` (${n})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

const cents = (n: number) => Math.round(n * 100);

/** Excel number formats for a range of columns, from a given row to the end of the sheet. */
function formatColumns(ws: XLSX.WorkSheet, fromRow: number, cols: number[], format: string) {
  const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
  for (let r = fromRow; r <= range.e.r; r++) {
    for (const c of cols) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === "n") cell.z = format;
    }
  }
}

export function exportJustificacionsExcel(
  despeses: Despesa[],
  imputacions: Imputacio[],
  projectes: Projecte[],
  partides: Partida[],
  exercici: number,
  equivalencies: Equivalencia[] = []
): Uint8Array {
  const wb = XLSX.utils.book_new();

  // Sort column (index in the base columns) chosen for each account
  const colByCompte = new Map<string, number>();
  for (const eq of equivalencies) {
    const col = eq.ordenar_per ? BASE_HEADERS.indexOf(eq.ordenar_per) : -1;
    if (col !== -1 && cleanStr(eq.compte)) colByCompte.set(cleanStr(eq.compte), col);
  }

  const totalsFactura = findTotalsFactura(despeses);

  // Index allocations by despesa_id and projecte_id
  const imputacionsMap = new Map<string, Map<string, Imputacio>>();
  for (const imp of imputacions) {
    if (!imputacionsMap.has(imp.despesa_id)) {
      imputacionsMap.set(imp.despesa_id, new Map());
    }
    imputacionsMap.get(imp.despesa_id)!.set(imp.projecte_id, imp);
  }

  // Active projects, plus closed ones that still have imputations (otherwise TOTAL COBERT
  // would include amounts with no project column)
  const imputedProjectIds = new Set(imputacions.filter(imp => imp.percentatge > 0 || imp.import !== 0).map(imp => imp.projecte_id));
  const activeProjects = projectes.filter(p => p.actiu || imputedProjectIds.has(p.id));
  // Imputations to projects that no longer exist in the catalog also get a column (as in the matriu)
  const knownProjectIds = new Set(projectes.map(p => p.id));
  const unknownProjectIds = new Set<string>();
  imputedProjectIds.forEach(id => {
    if (knownProjectIds.has(id)) return;
    unknownProjectIds.add(id);
    activeProjects.push({ id, codi: id, nom: id, financador: "", area: "", dates_text: "", actiu: false });
  });

  // Group despeses by Partida
  const despesesByPartida = new Map<string, Despesa[]>();
  for (const d of despeses) {
    const pId = d.partida_id || "SENSE_CORRESPONDENCIA";
    if (!despesesByPartida.has(pId)) {
      despesesByPartida.set(pId, []);
    }
    despesesByPartida.get(pId)!.push(d);
  }

  // 1. Resum Global Sheet
  const resumData: any[][] = [
    ["RESUM GENERAL DE JUSTIFICACIONS - SOM LLAR", "", "", "", ""],
    ["Exercici:", exercici, "", "Data generació:", avuiCa()],
    [],
    ["Partida", "Descripció Partida", "Num. Despeses", "Cost Total (€)", "Total Factura (€)", "Total Cobert (€)", "Total Disponible (€)", "Estat"]
  ];

  let sumCostTotal = 0;
  let sumTotalFactura = 0;
  let sumCobert = 0;
  let sumDisponible = 0;

  for (const [partidaId, list] of despesesByPartida.entries()) {
    const partidaObj = partides.find(p => p.id === partidaId);
    const nomPartida = partidaObj ? partidaObj.nom : partidaId;
    
    let partCost = 0;
    let partFact = 0;
    let partCobert = 0;
    let partDisp = 0;
    let excedides = 0;

    for (const d of list) {
      partCost += d.cost_total;
      partFact += d.total_factura;
      partCobert += d.import_total;
      partDisp += disponibleOf(d);
      if (d.estat === "excedida") excedides++;
    }

    sumCostTotal += partCost;
    sumTotalFactura += partFact;
    sumCobert += partCobert;
    sumDisponible += partDisp;

    resumData.push([
      partidaId,
      nomPartida,
      list.length,
      Math.round(partCost * 100) / 100,
      Math.round(partFact * 100) / 100,
      Math.round(partCobert * 100) / 100,
      Math.round(partDisp * 100) / 100,
      excedides > 0
        ? `ALERTA: ${excedides} factures >100%`
        : partCost !== 0 && cents(partDisp) === 0 ? "Completat 100%" : "En curs"
    ]);
  }

  resumData.push([]);
  resumData.push([
    "TOTALS",
    "",
    despeses.length,
    Math.round(sumCostTotal * 100) / 100,
    Math.round(sumTotalFactura * 100) / 100,
    Math.round(sumCobert * 100) / 100,
    Math.round(sumDisponible * 100) / 100,
    ""
  ]);

  const wsResum = XLSX.utils.aoa_to_sheet(resumData);
  formatColumns(wsResum, 4, [3, 4, 5, 6], "#,##0.00");
  const usedSheetNames = new Set<string>();
  XLSX.utils.book_append_sheet(wb, wsResum, uniqueSheetName("Resum Panel", usedSheetNames));

  // 2. Sheets per Partida
  for (const [partidaId, list] of despesesByPartida.entries()) {
    if (list.length === 0) continue;

    const safeSheetName = uniqueSheetName(partidaId, usedSheetNames);
    const sheetRows: any[][] = [];
    // Project columns start right after the base columns in every header row
    const padding = () => new Array(BASE_HEADERS.length).fill("");

    // Header Row 1: Empty
    sheetRows.push([]);

    // Header Row 2: Centre Cost
    const row2: any[] = padding();
    row2[BASE_HEADERS.length - 4] = "TOTAL COBERT";
    row2[BASE_HEADERS.length - 3] = "TOTAL DISPONIBLE";
    row2[BASE_HEADERS.length - 2] = "NO SUBVENCIONABLE";
    activeProjects.forEach(p => {
      row2.push(`CC: ${p.financador}/${p.area}/${p.codi}`);
      row2.push("");
    });
    sheetRows.push(row2);

    // Header Row 3: Finançador
    const row3: any[] = padding();
    activeProjects.forEach(p => {
      row3.push(p.financador || "-");
      row3.push("");
    });
    sheetRows.push(row3);

    // Header Row 4: Àrea
    const row4: any[] = padding();
    activeProjects.forEach(p => {
      row4.push(p.area || "-");
      row4.push("");
    });
    sheetRows.push(row4);

    // Header Row 5: Projecte
    const row5: any[] = padding();
    activeProjects.forEach(p => {
      row5.push(p.actiu ? p.codi : `${p.codi} (${unknownProjectIds.has(p.id) ? "DESCONEGUT" : "TANCAT"})`);
      row5.push("");
    });
    sheetRows.push(row5);

    // Header Row 6: Dates
    const row6: any[] = padding();
    activeProjects.forEach(p => {
      row6.push(p.dates_text || "");
      row6.push("");
    });
    sheetRows.push(row6);

    // Header Row 7: Base Column Headers
    const row7: any[] = [...BASE_HEADERS];

    activeProjects.forEach(p => {
      row7.push(`% ${p.codi}`);
      row7.push(`Import ${p.codi} (€)`);
    });
    sheetRows.push(row7);

    // Data Rows
    const dataRows: { compte: string; row: any[] }[] = [];
    for (const d of list) {
      const dImputacions = imputacionsMap.get(d.id);
      const totalCobert = d.import_total;
      const totalDisponible = disponibleOf(d);

      const dRow: any[] = [
        d.numapunte,
        d.ndoc_a3,
        d.financador,
        d.area,
        d.projecte_a3,
        d.pis,
        `${d.financador}/${d.area}/${d.projecte_a3}/${d.pis}`,
        d.compte_despesa,
        d.pis,
        d.descripcio_compte,
        d.descripcio_compte,
        d.proveidor,
        d.cif,
        d.factura,
        d.data_emissio ? formatDateCa(d.data_emissio) : "",
        d.data_pagament ? formatDateCa(d.data_pagament) : "",
        d.descripcio_linia,
        d.any_fiscal,
        d.base_imposable,
        d.iva,
        d.irpf,
        d.cost_total,
        d.total_factura,
        totalsFactura.get(d.id) ?? d.total_factura,
        totalCobert,
        totalDisponible,
        pctNoSubvencionable(d) / 100,
        importNoSubvencionable(d)
      ];

      // Append project pairs
      for (const p of activeProjects) {
        const imp = dImputacions?.get(p.id);
        if (imp && (imp.percentatge > 0 || imp.import !== 0)) {
          dRow.push(imp.percentatge / 100); // format as fraction for Excel %
          dRow.push(imp.import);
        } else {
          dRow.push(0);
          dRow.push(0);
        }
      }

      dataRows.push({ compte: d.compte_despesa, row: dRow });
    }
    sheetRows.push(...sortRowsByEquivalencia(dataRows, colByCompte));

    const ws = XLSX.utils.aoa_to_sheet(sheetRows);
    // Amounts and percentages of the data rows (they start after the 7 header rows)
    const amountCols = [18, 19, 20, 21, 22, 23, 24, 25, 27];
    const pctCols: number[] = [26];
    activeProjects.forEach((_, i) => {
      pctCols.push(BASE_HEADERS.length + i * 2);
      amountCols.push(BASE_HEADERS.length + i * 2 + 1);
    });
    formatColumns(ws, 7, amountCols, "#,##0.00");
    formatColumns(ws, 7, pctCols, "0.00%");
    XLSX.utils.book_append_sheet(wb, ws, safeSheetName);
  }

  // "array" works in the browser ("buffer" needs Node's Buffer)
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}
