import * as XLSX from "xlsx";
import { Despesa, Equivalencia, ImportSummary, Partida } from "./types";
import { canonicalPartidaId } from "./partides";

export function cleanStr(s: any): string {
  if (s === null || s === undefined) return "";
  return String(s)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

export function parseNum(val: any): number {
  if (val === null || val === undefined) return 0;
  if (typeof val === "number") return val;
  const raw = String(val).trim().replace(/[\s€]/g, "");
  let s: string;
  if (raw.includes(",")) {
    // 1.234,56 -> 1234.56
    s = raw.replace(/\./g, "").replace(",", ".");
  } else if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(raw)) {
    // 1.234.567 -> thousands separators (a leading 0 means a decimal: 0.125)
    s = raw.replace(/\./g, "");
  } else {
    // 1234.56 -> already a decimal point
    s = raw;
  }
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

export function formatDate(val: any): string {
  if (!val) return "";
  if (val instanceof Date) {
    // Local components: toISOString() would shift dates at local midnight to the previous day
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "number") {
    // Excel serial date to JS Date
    const date = new Date((val - (25567 + 2)) * 86400 * 1000);
    return !isNaN(date.getTime()) ? date.toISOString().split("T")[0] : "";
  }
  // Without the time part ("01/02/2026 10:00", "2026-02-01T10:00:00")
  const s = String(val).trim().split(/[ T]/)[0];
  // dd/mm/yyyy (or dd-mm-yyyy) to yyyy-mm-dd
  const parts = s.split(/[/-]/);
  if (parts.length === 3 && parts[0].length <= 2) {
    const d = parts[0].padStart(2, "0");
    const m = parts[1].padStart(2, "0");
    const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
    return `${y}-${m}-${d}`;
  }
  return s;
}

export interface SheetInfo {
  name: string;
  rowCount: number;
  isRecommended: boolean;
  score: number;
}

export interface WorkbookInspection {
  sheets: SheetInfo[];
  recommendedSheet: string;
  detectedColumns: { camp: string; nomColumna: string; trobada: boolean }[];
  sampleRows: {
    docA3: string;
    proveidor: string;
    factura: string;
    compte: string;
    descCompte: string;
    importTotal: number;
    partidaDetectada: string;
  }[];
}

function findHeaderRowIndex(rawRows: any[][]): number {
  for (let i = 0; i < Math.min(rawRows.length, 5); i++) {
    const row = rawRows[i] || [];
    const joined = row.map(c => cleanStr(c)).join(" ");
    if (
      joined.includes("compte") ||
      joined.includes("cuenta") ||
      joined.includes("factura") ||
      joined.includes("proveidor") ||
      joined.includes("proveedor")
    ) {
      return i;
    }
  }
  return 0;
}

/**
 * Maps each field to a column index (-1 if absent). Terms are tried in priority order, exact
 * header matches before partial ones, and a column already taken by a previous field can't be
 * reused (e.g. "Total Document A3" must not be read as the line total or the document number).
 */
function detectColumns(headers: string[]) {
  const cleanHeaders = headers.map(h => cleanStr(h));
  const claimed = new Set<number>();

  const find = (terms: string[], claim = true): number => {
    const cleanTerms = terms.map(t => cleanStr(t));
    for (const t of cleanTerms) {
      const c = cleanHeaders.findIndex((h, i) => !claimed.has(i) && h === t);
      if (c !== -1) {
        if (claim) claimed.add(c);
        return c;
      }
    }
    for (const t of cleanTerms) {
      const c = cleanHeaders.findIndex((h, i) => !claimed.has(i) && h !== "" && h.includes(t));
      if (c !== -1) {
        if (claim) claimed.add(c);
        return c;
      }
    }
    return -1;
  };

  // Most specific fields first
  const totalDocA3 = find(["totaldocumenta3", "totaldocumento", "totaldoc", "totalasiento"]);
  const totalLinia = find(["importtotaldelinia", "importetotaldelinea", "totaldelinia", "totaldelinea", "importtotal", "importetotal", "costtotal", "total"]);
  const base = find(["baseimposable", "baseimponible", "baseimp", "base"]);
  const iva = find(["importiva", "importeiva", "iva"]);
  const irpf = find(["importirpf", "importeirpf", "irpf", "retencio", "retencion"]);
  const dataPag = find(["datapagament", "fechapago", "datapag", "fechavencimiento", "venciment", "fvencimiento", "pagament", "pago"]);
  const data = find(["dataemissio", "datafactura", "fechaemision", "fechafactura", "fexpedicion", "femision", "data", "fecha"]);
  const descCompte = find(["descripciocomptedespesa", "descripciocompte", "descripcioncuenta", "descripciocuenta", "nomcompte", "titulocuenta", "desccta"]);
  const descLinia = find(["descripciolinia", "descripcionlinea", "concepte", "concepto", "descripcio", "descripcion", "texto", "linia", "linea"]);
  const compte = find(["comptedespesa", "codicompte", "cuentagasto", "subcuenta", "subcta", "codcta", "compte", "cuenta", "cta"]);
  const nif = find(["nifproveidor", "nifproveedor", "cifproveidor", "cifproveedor", "niftercero", "cif", "nif", "dni"]);
  const prov = find(["proveidor", "proveedor", "nomproveidor", "nomproveedor", "nombreproveedor", "raosocial", "razonsocial", "emisor", "tercero"]);
  const partidaDesti = find(["fulldesti", "fulladesti", "partidadesti", "partidapressupostaria", "partida", "desti", "destino"]);
  const factura = find(["numfactura", "nfactura", "nrofactura", "numfra", "factura", "fra"]);
  // The document number only: an exact "numapunte" header must never win over a partial
  // "Nº document A3" match (exact matches are tried first across all terms).
  const docA3 = find(["documenta3", "ndoca3", "ndoc", "numdoc", "documento"]);
  // Entry number: stored as numapunte and used for the ID when a line has no document number
  const apunte = find(["numapunte", "apunte", "asiento"], false);
  const fin = find(["financador", "financiador", "entitat", "entidad"]);
  const area = find(["area", "departament", "departamento", "seccion"]);
  const proj = find(["projecte", "proyecto"]);
  const pis = find(["pis", "piso", "immoble", "inmueble", "habitatge", "vivienda", "centre", "centro"]);

  return {
    totalDocA3, totalLinia, base, iva, irpf, dataPag, data, descCompte, descLinia, compte,
    nif, prov, partidaDesti, factura, docA3, apunte, fin, area, proj, pis,
  };
}

/**
 * Score sheet by invoice-affinity to auto-detect the best sheet to import
 */
function scoreSheet(sheetName: string, worksheet: XLSX.WorkSheet): number {
  const sLower = sheetName.toLowerCase();
  if (
    sLower.includes("instruccion") ||
    sLower.includes("resum") ||
    sLower.includes("panel") ||
    sLower.includes("equiv") ||
    sLower.includes("subtotal")
  ) {
    return -100;
  }
  const rawRows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
  if (!rawRows || rawRows.length < 2) return -100;

  let score = 0;
  if (sLower.includes("export")) score += 50;
  if (sLower.includes("gastos") || sLower.includes("despeses") || sLower.includes("factur")) score += 30;

  const headerRow = rawRows[0] || [];
  const joined = headerRow.map(c => cleanStr(c)).join(" ");
  if (joined.includes("compte") || joined.includes("cuenta") || joined.includes("cta")) score += 25;
  if (joined.includes("factura") || joined.includes("fra")) score += 25;
  if (joined.includes("proveidor") || joined.includes("proveedor")) score += 25;
  if (joined.includes("fulldesti") || joined.includes("partida") || joined.includes("desti")) score += 30;
  if (joined.includes("base")) score += 10;
  if (joined.includes("total")) score += 10;
  // Working grid of lines already checked and marked to transfer ("Traspassat"): it is what
  // gets justified, not the full A3 extract (which also has other years and payroll)
  if (sLower.includes("graella")) score += 40;
  if (joined.includes("traspassat")) score += 20;

  score += Math.min(rawRows.length / 100, 20);
  return score;
}

export function findBestSheet(workbook: XLSX.WorkBook, preferredSheet?: string): string {
  if (preferredSheet && workbook.Sheets[preferredSheet]) {
    return preferredSheet;
  }
  let bestSheet = workbook.SheetNames[0];
  let maxScore = -999;
  for (const s of workbook.SheetNames) {
    const sc = scoreSheet(s, workbook.Sheets[s]);
    if (sc > maxScore) {
      maxScore = sc;
      bestSheet = s;
    }
  }
  return bestSheet;
}

/**
 * Inspects the Excel file, returning available sheets, column mapping diagnosis, and a preview
 */
export function inspectA3Workbook(
  fileBuffer: ArrayBuffer | Uint8Array,
  preferredSheetName?: string
): WorkbookInspection {
  const workbook = XLSX.read(fileBuffer, { type: "array", cellDates: false });
  const recommendedSheet = findBestSheet(workbook, preferredSheetName);

  const sheets: SheetInfo[] = workbook.SheetNames.map(name => {
    const ws = workbook.Sheets[name];
    const rawRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });
    const score = scoreSheet(name, ws);
    return {
      name,
      rowCount: rawRows.length > 0 ? rawRows.length - 1 : 0,
      isRecommended: name === recommendedSheet,
      score,
    };
  });

  const worksheet = workbook.Sheets[recommendedSheet];
  const rawRows: any[][] = worksheet ? XLSX.utils.sheet_to_json(worksheet, { header: 1 }) : [];

  const headerRowIndex = findHeaderRowIndex(rawRows);
  const headers = (rawRows[headerRowIndex] || []).map(h => String(h || "").trim());
  const cols = detectColumns(headers);
  const colDocA3 = cols.docA3;
  const colFactura = cols.factura;
  const colProv = cols.prov;
  const colCompte = cols.compte;
  const colDescCompte = cols.descCompte;
  const colPartidaDesti = cols.partidaDesti;
  const colTotalLinia = cols.totalLinia;

  const detectedColumns = [
    { camp: "Document A3 / Asiento", nomColumna: colDocA3 !== -1 ? headers[colDocA3] : "No trobat", trobada: colDocA3 !== -1 },
    { camp: "Nº Factura", nomColumna: colFactura !== -1 ? headers[colFactura] : "No trobat", trobada: colFactura !== -1 },
    { camp: "Proveïdor", nomColumna: colProv !== -1 ? headers[colProv] : "No trobat", trobada: colProv !== -1 },
    { camp: "Compte Comptable", nomColumna: colCompte !== -1 ? headers[colCompte] : "No trobat", trobada: colCompte !== -1 },
    { camp: "Descripció Compte", nomColumna: colDescCompte !== -1 ? headers[colDescCompte] : "No trobat", trobada: colDescCompte !== -1 },
    { camp: "Partida Destí (Directa)", nomColumna: colPartidaDesti !== -1 ? headers[colPartidaDesti] : "Per equivalència", trobada: colPartidaDesti !== -1 },
    { camp: "Import Total", nomColumna: colTotalLinia !== -1 ? headers[colTotalLinia] : "No trobat", trobada: colTotalLinia !== -1 },
  ];

  const sampleRows: WorkbookInspection["sampleRows"] = [];
  for (let r = headerRowIndex + 1; r < Math.min(rawRows.length, headerRowIndex + 10); r++) {
    const row = rawRows[r];
    if (!row || row.every(c => c === null || c === undefined || String(c).trim() === "")) continue;
    const doc = colDocA3 !== -1 && row[colDocA3] ? String(row[colDocA3]).trim() : `Línia ${r}`;
    const prov = colProv !== -1 && row[colProv] ? String(row[colProv]).trim() : "-";
    const fra = colFactura !== -1 && row[colFactura] ? String(row[colFactura]).trim() : "-";
    const compte = colCompte !== -1 && row[colCompte] ? String(row[colCompte]).trim() : "-";
    const descCompte = colDescCompte !== -1 && row[colDescCompte] ? String(row[colDescCompte]).trim() : "-";
    const imp = colTotalLinia !== -1 ? parseNum(row[colTotalLinia]) : 0;
    const desti = colPartidaDesti !== -1 && row[colPartidaDesti] ? String(row[colPartidaDesti]).trim() : "";

    sampleRows.push({
      docA3: doc,
      proveidor: prov,
      factura: fra,
      compte,
      descCompte,
      importTotal: imp,
      partidaDetectada: desti || (compte ? `Assignar per compte ${compte}` : "Sense compte"),
    });

    if (sampleRows.length >= 3) break;
  }

  return {
    sheets,
    recommendedSheet,
    detectedColumns,
    sampleRows,
  };
}

/**
 * Main parser: processes the selected sheet with multi-level partida resolution
 */
export function parseA3Excel(
  fileBuffer: ArrayBuffer | Uint8Array,
  equivalencies: Equivalencia[],
  existingDespeses: Despesa[] = [],
  preferredSheetName?: string,
  /** Other sheets with the same columns whose lines are added (e.g. "Negatius": credit notes) */
  extraSheetNames: string[] = [],
  /** Catalog partides: a code read from the file is stored with the catalog's spelling */
  partides: Pick<Partida, "id">[] = []
): ImportSummary {
  const workbook = XLSX.read(fileBuffer, { type: "array", cellDates: false });

  const sheetName = findBestSheet(workbook, preferredSheetName);
  const worksheet = workbook.Sheets[sheetName];
  if (!worksheet) {
    throw new Error(`No s'ha trobat cap full de dades anomenat '${sheetName}' al fitxer Excel.`);
  }

  const rawRows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
  if (!rawRows || rawRows.length < 2) {
    throw new Error(`El full '${sheetName}' no conté files de dades suficients.`);
  }

  // Find header row (usually row 0 or row 1)
  const headerRowIndex = findHeaderRowIndex(rawRows);
  const headers = (rawRows[headerRowIndex] || []).map(h => String(h || "").trim());
  const cols = detectColumns(headers);

  // Lines of the extra sheets, reordered to the main sheet's columns by header name
  const fullsAfegits: string[] = [];
  for (const extra of extraSheetNames) {
    const ws = workbook.Sheets[extra];
    if (!ws || extra === sheetName) continue;
    const xRows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1 });
    const xHeaderIdx = findHeaderRowIndex(xRows);
    const xHeaders = (xRows[xHeaderIdx] || []).map(h => cleanStr(h));
    const mapIdx = headers.map(h => (cleanStr(h) ? xHeaders.indexOf(cleanStr(h)) : -1));
    // Only sheets with the essential columns of the main sheet
    const essentials = [cols.compte, cols.base, cols.docA3].filter(c => c !== -1);
    if (essentials.some(c => mapIdx[c] === -1)) continue;
    for (let i = xHeaderIdx + 1; i < xRows.length; i++) {
      const xr = xRows[i];
      if (xr) rawRows.push(mapIdx.map(j => (j === -1 ? undefined : xr[j])));
    }
    fullsAfegits.push(extra);
  }

  const colApunte = cols.apunte;
  const colFin = cols.fin;
  const colArea = cols.area;
  const colProj = cols.proj;
  const colPis = cols.pis;
  const colProv = cols.prov;
  const colNif = cols.nif;
  const colDocA3 = cols.docA3;
  const colFactura = cols.factura;
  const colData = cols.data;
  const colDataPag = cols.dataPag;
  const colCompte = cols.compte;
  const colDescCompte = cols.descCompte;
  const colPartidaDesti = cols.partidaDesti;
  const colDescLinia = cols.descLinia;
  const colBase = cols.base;
  const colIva = cols.iva;
  const colIrpf = cols.irpf;
  const colTotalLinia = cols.totalLinia;
  const colTotalDocA3 = cols.totalDocA3;

  // Diagnosis of detected columns
  const columnesDetectades = [
    { camp: "Document A3", nomColumna: colDocA3 !== -1 ? headers[colDocA3] : "No trobat", trobada: colDocA3 !== -1 },
    { camp: "Factura", nomColumna: colFactura !== -1 ? headers[colFactura] : "No trobat", trobada: colFactura !== -1 },
    { camp: "Proveïdor", nomColumna: colProv !== -1 ? headers[colProv] : "No trobat", trobada: colProv !== -1 },
    { camp: "Compte Comptable", nomColumna: colCompte !== -1 ? headers[colCompte] : "No trobat", trobada: colCompte !== -1 },
    { camp: "Partida Directa", nomColumna: colPartidaDesti !== -1 ? headers[colPartidaDesti] : "No present", trobada: colPartidaDesti !== -1 },
    { camp: "Import Línia", nomColumna: colTotalLinia !== -1 ? headers[colTotalLinia] : "No trobat", trobada: colTotalLinia !== -1 },
  ];

  // Build dictionary of equivalencies
  const dictComptes: { [compte: string]: string } = {};
  const dictDescripcions: { [desc: string]: string } = {};
  for (const eq of equivalencies) {
    if (eq.compte && eq.partida_id) {
      const cClean = cleanStr(eq.compte);
      dictComptes[cClean] = eq.partida_id;
      const digitsOnly = cClean.replace(/[^0-9]/g, "");
      if (digitsOnly) dictComptes[digitsOnly] = eq.partida_id;
    }
    if (eq.descripcio && eq.partida_id) {
      dictDescripcions[cleanStr(eq.descripcio)] = eq.partida_id;
    }
  }

  // Grouping structures
  interface GroupAcc {
    sampleRow: any[];
    docA3: string;
    apunte: string;
    /** Stable part of the ID for groups without invoice number (ICF instalments) */
    idHint: string;
    factura: string;
    proveidor: string;
    cifList: Set<string>;
    facturesList: Set<string>;
    conceptesList: Set<string>;
    base: number;
    iva: number;
    irpf: number;
    costTotal: number;
    totalDocA3: number;
    partidaId: string;
    /** ICF: account whose equivalence gave the partida */
    icfPartidaCompte?: string;
    partidesVistes: Set<string>;
    compte: string;
    descCompte: string;
    dataEmissio: string;
    dataPagament: string;
    pis: string;
    area: string;
    financador: string;
    projecteA3: string;
  }

  const groups: { [clave: string]: GroupAcc } = {};
  const orderOfClaves: string[] = [];

  let totalFilesLlegides = 0;
  let liniesPersonalExcloses = 0;
  // Range of entry numbers in the file: existing despeses inside it that no longer appear
  // were probably deleted or renumbered in A3
  let apuntMin = Infinity;
  let apuntMax = -Infinity;
  const unmappedAccountsTracker = new Map<string, { desc: string; count: number }>();

  for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row.every(c => c === null || c === undefined || String(c).trim() === "")) {
      continue;
    }
    totalFilesLlegides++;

    const apunteVal = colApunte !== -1 && row[colApunte] ? String(row[colApunte]).trim() : "";
    const docVal = colDocA3 !== -1 && row[colDocA3] ? String(row[colDocA3]).trim() : "";
    const docA3 = docVal || apunteVal || `ROW_${r}`;

    const factura = colFactura !== -1 && row[colFactura] ? String(row[colFactura]).trim() : "";
    const proveidor = colProv !== -1 && row[colProv] ? String(row[colProv]).trim() : "";
    const pNorm = proveidor.toUpperCase();
    const isIkea = pNorm.includes("IKEA");

    const rowCompte = colCompte !== -1 && row[colCompte] !== undefined ? String(row[colCompte]).trim() : "";
    const rowDescCompte = colDescCompte !== -1 && row[colDescCompte] !== undefined ? String(row[colDescCompte]).trim() : "";
    const rowPartidaDesti = colPartidaDesti !== -1 && row[colPartidaDesti] !== undefined ? String(row[colPartidaDesti]).trim() : "";
    
    // Resolve partida (Multi-level)
    let targetPartida = "SENSE_CORRESPONDENCIA";

    // 1. Direct Partida column in the Excel (e.g. 'Full destí' / 'Partida')
    if (rowPartidaDesti && rowPartidaDesti !== "0" && rowPartidaDesti !== "-" && rowPartidaDesti !== "") {
      const rawP = rowPartidaDesti.toUpperCase().trim();
      targetPartida = rawP.startsWith("DD_") ? rawP : `DD_${rawP}`;
    }

    // 2. By Account (exact clean or digits-only)
    if (targetPartida === "SENSE_CORRESPONDENCIA" && rowCompte) {
      const cClean = cleanStr(rowCompte);
      const digitsOnly = cClean.replace(/[^0-9]/g, "");
      if (dictComptes[cClean]) {
        targetPartida = dictComptes[cClean];
      } else if (dictComptes[digitsOnly]) {
        targetPartida = dictComptes[digitsOnly];
      }
    }

    // 3. By Account Description
    if (targetPartida === "SENSE_CORRESPONDENCIA" && rowDescCompte) {
      const dClean = cleanStr(rowDescCompte);
      if (dictDescripcions[dClean]) {
        targetPartida = dictDescripcions[dClean];
      } else if (rowDescCompte.toUpperCase().startsWith("DD_")) {
        targetPartida = rowDescCompte.toUpperCase().trim();
      }
    }

    // "DD_PROFESS ADMC I GESTIO" (uppercased above) is the catalog's "DD_PROFESS ADMC i GESTIO":
    // a different spelling would create a second partida
    targetPartida = canonicalPartidaId(targetPartida, partides);

    // Payroll (salaries, severance, social security) without an equivalence is never stored:
    // its lines carry personal data and are justified outside this tool
    if (targetPartida === "SENSE_CORRESPONDENCIA" && isPersonalAccount(rowCompte)) {
      liniesPersonalExcloses++;
      continue;
    }

    const apunteNum = Number(apunteVal);
    if (apunteVal && Number.isFinite(apunteNum) && apunteNum > 0) {
      apuntMin = Math.min(apuntMin, apunteNum);
      apuntMax = Math.max(apuntMax, apunteNum);
    }

    // Track unmapped
    if (targetPartida === "SENSE_CORRESPONDENCIA" && rowCompte) {
      const key = rowCompte;
      if (!unmappedAccountsTracker.has(key)) {
        unmappedAccountsTracker.set(key, { desc: rowDescCompte, count: 0 });
      }
      unmappedAccountsTracker.get(key)!.count++;
    }

    const descLiniaVal = colDescLinia !== -1 && row[colDescLinia] ? String(row[colDescLinia]).trim() : "";
    const pisVal = colPis !== -1 && row[colPis] ? String(row[colPis]).trim() : "";
    const senseFactura = !factura || factura === "0";
    // ICF loan instalments: capital and interest of the same flat and concept in one line
    const isIcf = senseFactura && /\bICF\b/i.test(descLiniaVal);

    let clave: string;
    if (isIcf) {
      // One despesa per document and flat: capital (520…) and interest (662…) are merged even
      // when one of the two accounts has no equivalence or the descriptions differ slightly.
      // The partida is resolved below from the accounts that do have one.
      clave = `ICF||${docA3}||${cleanStr(pisVal)}`;
    } else if (senseFactura) {
      clave = `SENSE_FRA_${r}`;
    } else if (isIkea) {
      clave = `${docA3}||${factura}||${targetPartida}`;
    } else {
      clave = `${docA3}||${targetPartida}`;
    }

    const nifVal = colNif !== -1 && row[colNif] ? String(row[colNif]).trim() : "";
    const baseVal = colBase !== -1 ? parseNum(row[colBase]) : 0;
    const ivaVal = colIva !== -1 ? parseNum(row[colIva]) : 0;
    const irpfVal = colIrpf !== -1 ? parseNum(row[colIrpf]) : 0;
    // Cost total = base + IVA (gross, before withholding). A3's "Import total de línia" is
    // already base + IVA - IRPF, so it is only used when the file has no base/IVA columns.
    // IRPF is subtracted once, later: total factura = cost total - IRPF
    const costVal = colBase !== -1 || colIva !== -1
      ? baseVal + ivaVal
      : (colTotalLinia !== -1 ? parseNum(row[colTotalLinia]) : 0);
    const docTotalVal = colTotalDocA3 !== -1 ? parseNum(row[colTotalDocA3]) : 0;

    if (!groups[clave]) {
      orderOfClaves.push(clave);
      groups[clave] = {
        sampleRow: row,
        docA3,
        apunte: apunteVal,
        idHint: isIcf ? `ICF_${pisVal}` : "",
        factura,
        proveidor,
        cifList: new Set(),
        facturesList: new Set(),
        conceptesList: new Set(),
        base: 0,
        iva: 0,
        irpf: 0,
        costTotal: 0,
        totalDocA3: 0,
        partidaId: targetPartida,
        partidesVistes: new Set(),
        compte: rowCompte,
        descCompte: rowDescCompte,
        dataEmissio: colData !== -1 ? formatDate(row[colData]) : "",
        dataPagament: colDataPag !== -1 ? formatDate(row[colDataPag]) : "",
        pis: pisVal,
        area: colArea !== -1 && row[colArea] ? String(row[colArea]).trim() : "",
        financador: colFin !== -1 && row[colFin] ? String(row[colFin]).trim() : "",
        projecteA3: colProj !== -1 && row[colProj] ? String(row[colProj]).trim() : "",
      };
    }

    const g = groups[clave];
    if (isIcf) {
      // Partida: the one of the lowest account that has an equivalence (an unmapped capital
      // account does not leave the instalment without partida)
      const mapped = targetPartida !== "SENSE_CORRESPONDENCIA";
      const groupMapped = g.partidaId !== "SENSE_CORRESPONDENCIA";
      if (mapped && (!groupMapped || Number(rowCompte) < Number(g.icfPartidaCompte ?? Infinity))) {
        g.partidaId = targetPartida;
        g.icfPartidaCompte = rowCompte;
      }
      // A grouped ICF instalment keeps the lowest account, as the justification macro does
      if (rowCompte && Number(rowCompte) < Number(g.compte)) {
        g.compte = rowCompte;
        g.descCompte = rowDescCompte;
      }
    }
    if (nifVal) g.cifList.add(nifVal);
    if (factura && factura !== "0") g.facturesList.add(factura);
    if (descLiniaVal) g.conceptesList.add(descLiniaVal);
    g.partidesVistes.add(targetPartida);

    g.base += baseVal;
    g.iva += ivaVal;
    g.irpf += irpfVal;
    g.costTotal += costVal;
    // The document total repeats on each line (credit notes are negative): keep the largest in absolute value
    if (Math.abs(docTotalVal) > Math.abs(g.totalDocA3)) g.totalDocA3 = docTotalVal;
  }

  // Build map of existing despeses to detect updates/modifications
  const existingMap = new Map<string, Despesa>();
  for (const d of existingDespeses) {
    existingMap.set(d.id, d);
  }

  let facturesNoves = 0;
  let facturesExistents = 0;
  let facturesModificades = 0;
  let senseCorrespondencia = 0;
  const resultDespeses: Despesa[] = [];

  // An invoice split across several partides produces one despesa per partida: "compartida"
  const partidesPerDocument = new Map<string, Set<string>>();
  for (const clave of orderOfClaves) {
    const g = groups[clave];
    const docKey = `${g.docA3}||${Array.from(g.facturesList).join(" + ") || g.factura}`;
    if (!partidesPerDocument.has(docKey)) partidesPerDocument.set(docKey, new Set());
    partidesPerDocument.get(docKey)!.add(g.partidaId);
  }

  // 1st pass: build despeses with a stable ID, unique within this import
  const usedIds = new Set<string>();
  for (const clave of orderOfClaves) {
    const g = groups[clave];
    
    // Total factura = cost total - IRPF (per business rule & script solution)
    const baseTotal = Math.round(g.base * 100) / 100;
    const ivaTotal = Math.round(g.iva * 100) / 100;
    const irpfTotal = Math.round(g.irpf * 100) / 100;
    const costTotal = Math.round(g.costTotal * 100) / 100;
    const totalFactura = Math.round((costTotal - irpfTotal) * 100) / 100;

    const facturasStr = Array.from(g.facturesList).join(" + ") || g.factura;
    const cifStr = Array.from(g.cifList).join(" + ");
    const conceptesStr = Array.from(g.conceptesList).join(" // ");

    // Stable ID. Lines without invoice number of the same document would collide:
    // the first keeps the historical ID and the following ones get a suffix.
    const baseId = `${g.docA3}_${facturasStr || g.idHint}_${g.partidaId}`.replace(/[^a-zA-Z0-9_-]/g, "_");
    let cleanId = baseId;
    for (let n = 2; usedIds.has(cleanId); n++) {
      cleanId = `${baseId}_${n}`;
    }
    usedIds.add(cleanId);

    if (g.partidaId === "SENSE_CORRESPONDENCIA") {
      senseCorrespondencia++;
    }

    const yearVal = g.dataEmissio ? parseInt(g.dataEmissio.split("-")[0]) : new Date().getFullYear();

    resultDespeses.push({
      id: cleanId,
      numapunte: g.apunte || g.docA3,
      ndoc_a3: g.docA3,
      financador: g.financador,
      area: g.area,
      projecte_a3: g.projecteA3,
      pis: g.pis,
      compte_despesa: g.compte,
      descripcio_compte: g.descCompte,
      proveidor: g.proveidor,
      cif: cifStr,
      factura: facturasStr,
      data_emissio: g.dataEmissio,
      data_pagament: g.dataPagament,
      descripcio_linia: conceptesStr,
      any_fiscal: isNaN(yearVal) ? new Date().getFullYear() : yearVal,
      base_imposable: baseTotal,
      iva: ivaTotal,
      irpf: irpfTotal,
      cost_total: costTotal,
      total_factura: totalFactura,
      ...(colTotalDocA3 !== -1 && g.totalDocA3 ? { total_document_a3: Math.round(g.totalDocA3 * 100) / 100 } : {}),
      partida_id: g.partidaId,
      modificat_a3: false,
      es_compartida: (partidesPerDocument.get(`${g.docA3}||${facturasStr}`)?.size || 0) > 1,
      estat: "pendent",
      percentatge_total: 0,
      import_total: 0,
    });
  }

  // 2nd pass: the ID contains the invoice number and the partida resolved at import time, so
  // the same A3 document gets a new ID when A3 corrects the invoice number, when an equivalence
  // changes (e.g. SENSE_CORRESPONDENCIA -> DD_X) or when despeses were imported before the
  // document number was read correctly (ndoc_a3 held the entry number). Relink each new despesa
  // to the existing one of the same document when the match is unambiguous.
  const { orfes } = relinkExisting(resultDespeses, existingDespeses, usedIds);

  // Existing despeses whose entry number is inside the file's range but are not in the file:
  // probably deleted or renumbered in A3. Only reported, never changed automatically.
  const finalIds = new Set(resultDespeses.map(d => d.id));
  const orfesSet = new Set(orfes);
  // Payroll imported by earlier versions (no equivalence): must not stay stored
  const despesesPersonals = existingDespeses
    .filter(e => !finalIds.has(e.id) && e.partida_id === "SENSE_CORRESPONDENCIA" && isPersonalAccount(e.compte_despesa))
    .map(e => e.id);
  const personalsSet = new Set(despesesPersonals);
  const despesesDesaparegudes = existingDespeses
    .filter(e => {
      if (finalIds.has(e.id) || orfesSet.has(e.id) || personalsSet.has(e.id)) return false;
      const n = Number(e.numapunte);
      return isValidApunte(e.numapunte) && Number.isFinite(n) && n >= apuntMin && n <= apuntMax;
    })
    .map(e => e.id);

  // 3rd pass: compare with existing despeses
  for (const d of resultDespeses) {
    const existing = existingMap.get(d.id);
    if (existing) {
      facturesExistents++;
      // Check if amounts changed in A3
      if (
        Math.abs(existing.total_factura - d.total_factura) > 0.01 ||
        Math.abs(existing.cost_total - d.cost_total) > 0.01 ||
        Math.abs(existing.base_imposable - d.base_imposable) > 0.01
      ) {
        d.modificat_a3 = true;
        facturesModificades++;
      }
      d.estat = existing.estat;
      d.percentatge_total = existing.percentatge_total;
      d.import_total = existing.import_total;
    } else {
      facturesNoves++;
    }
  }

  const comptesSenseCorrespondencia = Array.from(unmappedAccountsTracker.entries())
    .map(([compte, data]) => ({
      compte,
      descripcio: data.desc,
      count: data.count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    totalFilesLlegides,
    facturesNoves,
    facturesExistents,
    facturesModificades,
    senseCorrespondencia,
    despeses: resultDespeses,
    fullUtilitzat: sheetName,
    columnesDetectades,
    comptesSenseCorrespondencia,
    despesesOrfes: orfes,
    despesesDesaparegudes,
    despesesPersonals,
    liniesPersonalExcloses,
    fullsAfegits,
  };
}

/** Payroll accounts (640 salaries, 641 severance, 642 social security). */
export function isPersonalAccount(compte: string): boolean {
  return /^64[012]/.test(String(compte || "").replace(/[^0-9]/g, ""));
}

/** An entry number that identifies an A3 document (not empty, not 0, not a row fallback). */
function isValidApunte(a: string | undefined): a is string {
  return !!a && a !== "0" && !a.startsWith("ROW_");
}

/**
 * Gives each new despesa without an ID match the ID of an existing despesa of the same A3
 * document, so imputacions and manual changes are kept. Within a document, pairs are made by
 * partida, then by invoice number, then 1-to-1 if a single despesa is left on each side.
 * Existing despeses of a document present in this import that remain unpaired are returned as
 * orphans: A3 no longer has them (the document was split differently or corrected).
 */
export function relinkExisting(
  parsed: Despesa[],
  existing: Despesa[],
  usedIds: Set<string> = new Set(parsed.map(d => d.id))
): { orfes: string[] } {
  const existingIds = new Set(existing.map(d => d.id));
  const matched = new Set(parsed.filter(d => existingIds.has(d.id)).map(d => d.id));

  // A document is identified by its number and, when valid, by its entry number. Despeses
  // imported before the fix stored the entry number in both ndoc_a3 and numapunte.
  const docKeys = (d: Despesa): string[] => {
    // A row-number fallback is not a document: the same row of another file is another line
    const keys = d.ndoc_a3.startsWith("ROW_") ? [] : [`D:${d.ndoc_a3}`];
    if (isValidApunte(d.numapunte)) keys.push(`A:${d.numapunte}`);
    if (isValidApunte(d.ndoc_a3)) keys.push(`A:${d.ndoc_a3}`);
    return keys;
  };

  const unmatchedExisting = existing.filter(d => !matched.has(d.id));
  const existingByKey = new Map<string, Despesa[]>();
  for (const d of unmatchedExisting) {
    for (const k of docKeys(d)) existingByKey.set(k, [...(existingByKey.get(k) || []), d]);
  }

  // Unmatched parsed despeses grouped by document (ndoc_a3 is the grouping key of the parser)
  const parsedByDoc = new Map<string, Despesa[]>();
  for (const d of parsed) {
    if (matched.has(d.id)) continue;
    parsedByDoc.set(d.ndoc_a3, [...(parsedByDoc.get(d.ndoc_a3) || []), d]);
  }

  const taken = new Set<string>();
  const link = (p: Despesa, e: Despesa) => {
    if (usedIds.has(e.id)) return;
    usedIds.delete(p.id);
    p.id = e.id;
    usedIds.add(e.id);
    taken.add(e.id);
  };
  const pairBy = (ps: Despesa[], es: Despesa[], key: (d: Despesa) => string) => {
    const count = (list: Despesa[]) => {
      const m = new Map<string, number>();
      list.forEach(d => m.set(key(d), (m.get(key(d)) || 0) + 1));
      return m;
    };
    const pc = count(ps), ec = count(es);
    for (const p of ps) {
      const k = key(p);
      if (pc.get(k) !== 1 || ec.get(k) !== 1) continue;
      const e = es.find(x => key(x) === k)!;
      link(p, e);
    }
  };

  for (const ps of parsedByDoc.values()) {
    const candidates = new Map<string, Despesa>();
    for (const k of docKeys(ps[0])) {
      for (const e of existingByKey.get(k) || []) candidates.set(e.id, e);
    }
    const free = () => Array.from(candidates.values()).filter(e => !taken.has(e.id));
    const pending = () => ps.filter(p => !existingIds.has(p.id));
    if (candidates.size === 0) continue;
    pairBy(pending(), free(), d => d.partida_id);
    pairBy(pending(), free(), d => d.factura);
    const lp = pending(), le = free();
    if (lp.length === 1 && le.length === 1) link(lp[0], le[0]);
  }

  // Despeses imported with a row-number ID (line without document or entry number, e.g. entry 0):
  // they can only be recognised by invoice number and partida
  const legacyKey = (d: Despesa) => `${d.factura}||${d.partida_id}`;
  const isLegacy = (d: Despesa) => d.ndoc_a3.startsWith("ROW_");
  pairBy(
    parsed.filter(p => !existingIds.has(p.id) && p.factura),
    unmatchedExisting.filter(e => isLegacy(e) && e.factura && !taken.has(e.id)),
    legacyKey
  );

  // Orphans: existing despeses of a document that appears in this import and got no pair
  const finalIds = new Set(parsed.map(d => d.id));
  const importedKeys = new Set(parsed.flatMap(docKeys));
  const importedLegacyKeys = new Set(parsed.filter(p => p.factura).map(legacyKey));
  const orfes = unmatchedExisting
    .filter(e => !finalIds.has(e.id) && (
      docKeys(e).some(k => importedKeys.has(k)) ||
      (isLegacy(e) && !!e.factura && importedLegacyKeys.has(legacyKey(e)))
    ))
    .map(e => e.id);
  return { orfes };
}
