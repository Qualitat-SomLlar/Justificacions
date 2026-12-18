import * as XLSX from "xlsx";
import { InformeProjecte } from "./informes";
import { formatDateCa, formatPeriode } from "./periode";
import { comparativaPressupost } from "./pressupost_linies";

/** Numeric cells of the given columns, from a given row to the end of the sheet, get an Excel format. */
function formatColumns(ws: XLSX.WorkSheet, fromRow: number, cols: number[], format: string) {
  const range = XLSX.utils.decode_range(ws["!ref"] || "A1");
  for (let r = fromRow; r <= range.e.r; r++) {
    for (const c of cols) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && cell.t === "n") cell.z = format;
    }
  }
}

function formatCell(ws: XLSX.WorkSheet, r: number, c: number, format: string) {
  const cell = ws[XLSX.utils.encode_cell({ r, c })];
  if (cell && cell.t === "n") cell.z = format;
}

const ESTAT_TEXT = {
  sense: "Sense pressupost definit",
  ok: "En curs",
  alerta: "Prop del límit",
  excedit: "Pressupost superat",
} as const;

/** Justification report of one project: a summary sheet and the detail of every imputed invoice. */
export function exportInformeProjecteExcel(informe: InformeProjecte, exercici: number): Uint8Array {
  const { projecte, periode, files, perPartida, total, foraPeriode, execucio } = informe;
  const wb = XLSX.utils.book_new();

  const resum: any[][] = [
    [`INFORME DE JUSTIFICACIÓ - ${projecte.codi}`],
    [],
    ["Projecte", projecte.codi],
    ["Nom", projecte.nom],
    ["Finançador", projecte.financador || "-"],
    ["Àrea", projecte.area || "-"],
    ["Període de justificació", formatPeriode(periode)],
    ["Exercici", exercici],
    ["Data generació", new Date().toLocaleDateString("ca-ES")],
    [],
    ["Pressupost total (€)", execucio.pressupost || "-"],
    ["Total imputat (€)", total],
    ["% executat", execucio.pressupost ? execucio.pct / 100 : "-"],
    ["Pressupost disponible (€)", execucio.pressupost ? execucio.disponible : "-"],
    ["Estat del pressupost", ESTAT_TEXT[execucio.estat]],
    ["Factures imputades", files.length],
    ["Factures fora del període", foraPeriode.count],
    ["Import fora del període (€)", foraPeriode.total],
    ["Fora del període pendents de revisar", foraPeriode.pendents],
    ["Factures d'altres exercicis", informe.altresExercicis.count],
    ["Import d'altres exercicis (€)", informe.altresExercicis.total],
    ["Justificació presentada", projecte.justificacio_presentada ? formatDateCa(projecte.justificacio_presentada.data.slice(0, 10)) : "No"],
    [],
    ["Partida", "Descripció partida", "Núm. factures", "Total imputat (€)"],
  ];
  for (const p of perPartida) resum.push([p.partida_id, p.partida_nom, p.count, p.total]);
  resum.push([]);
  resum.push(["TOTAL", "", files.length, total]);

  const wsResum = XLSX.utils.aoa_to_sheet(resum);
  wsResum["!cols"] = [{ wch: 34 }, { wch: 40 }, { wch: 16 }, { wch: 20 }];
  // Rows of the figures block: 10 budget, 11 imputed, 12 % executed, 13 available, 17 amount
  // outside the period, 20 amount of other exercicis
  for (const r of [10, 11, 13, 17, 20]) formatCell(wsResum, r, 1, "#,##0.00");
  formatCell(wsResum, 12, 1, "0.00%");
  // Partida table: starts at row 24 (after its header)
  formatColumns(wsResum, 24, [3], "#,##0.00");
  XLSX.utils.book_append_sheet(wb, wsResum, "Resum");

  const header = [
    "DATA EMISSIÓ", "DATA PAGAMENT", "NDOC_A3", "FACTURA", "PROVEÏDOR", "CIF", "PARTIDA", "DESCRIPCIÓ LÍNIA",
    "TOTAL FACTURA", "COST PARTIDA", "% IMPUTAT", "IMPORT IMPUTAT", "FORA DE PERÍODE", "EXERCICI", "OBSERVACIONS",
  ];
  const rows: any[][] = [header];
  for (const f of files) {
    rows.push([
      formatDateCa(f.despesa.data_emissio),
      f.despesa.data_pagament ? formatDateCa(f.despesa.data_pagament) : "",
      f.despesa.ndoc_a3,
      f.despesa.factura,
      f.despesa.proveidor,
      f.despesa.cif,
      f.partida_id,
      f.despesa.descripcio_linia,
      f.total_factura,
      f.despesa.cost_total,
      f.percentatge / 100,
      f.import,
      f.foraPeriode ? (f.foraPeriodeRevisat ? "SÍ (REVISAT)" : "SÍ") : "",
      f.exercici || exercici,
      f.observacions,
    ]);
  }
  rows.push([]);
  rows.push(["TOTAL", "", "", "", "", "", "", "", "", "", "", total, "", "", ""]);

  const wsFactures = XLSX.utils.aoa_to_sheet(rows);
  wsFactures["!cols"] = [
    { wch: 13 }, { wch: 13 }, { wch: 12 }, { wch: 16 }, { wch: 30 }, { wch: 12 }, { wch: 28 },
    { wch: 40 }, { wch: 15 }, { wch: 15 }, { wch: 11 }, { wch: 16 }, { wch: 16 }, { wch: 10 }, { wch: 30 },
  ];
  formatColumns(wsFactures, 1, [8, 9, 11], "#,##0.00");
  formatColumns(wsFactures, 1, [10], "0.00%");
  XLSX.utils.book_append_sheet(wb, wsFactures, "Factures");

  // Budget committed with the funder, by category
  if (projecte.pressupost_linies?.length) {
    const comp = comparativaPressupost(projecte.pressupost_linies, new Map(perPartida.map(p => [p.partida_id, p.total])));
    const prows: (string | number)[][] = [
      ["GRUP", "CATEGORIA", "PARTIDES", "COMPROMÈS", "IMPUTAT A LA WEB", "FORA DE LA WEB", "TOTAL JUSTIFICAT", "DESVIACIÓ", "% EXECUCIÓ"],
      ...comp.files.map(x => [x.linia.grup || "", x.linia.nom, x.linia.partides.join(", "), x.linia.pressupost, x.imputat, x.altres, x.total, x.desviacio, x.pct === null ? "" : x.pct / 100]),
      ["", "TOTAL", "", comp.pressupost, comp.imputat, comp.altres, comp.total, comp.desviacio, comp.pressupost ? comp.total / comp.pressupost : ""],
    ];
    if (comp.senseLinia.length) {
      prows.push([], ["Imputat en partides fora de les categories"], ...comp.senseLinia.map(x => ["", "", x.partida_id, "", x.imputat]));
    }
    const wsP = XLSX.utils.aoa_to_sheet(prows);
    wsP["!cols"] = [{ wch: 22 }, { wch: 44 }, { wch: 44 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 11 }];
    formatColumns(wsP, 1, [3, 4, 5, 6, 7], "#,##0.00");
    formatColumns(wsP, 1, [8], "0.00%");
    XLSX.utils.book_append_sheet(wb, wsP, "Pressupost");
  }

  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}
