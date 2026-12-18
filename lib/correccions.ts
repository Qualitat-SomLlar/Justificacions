import { CampCorregible, CorreccioDespesa, Despesa } from "./types";
import { formatDateCa } from "./periode";

/** Fields of a despesa that can be corrected in the app, in the order they are shown */
export const CAMPS_CORREGIBLES: { camp: CampCorregible; label: string; tipus: "text" | "data" | "import" }[] = [
  { camp: "proveidor", label: "Proveïdor", tipus: "text" },
  { camp: "cif", label: "CIF / NIF", tipus: "text" },
  { camp: "factura", label: "Núm. factura", tipus: "text" },
  { camp: "data_emissio", label: "Data emissió", tipus: "data" },
  { camp: "descripcio_linia", label: "Descripció de línia", tipus: "text" },
  { camp: "compte_despesa", label: "Compte de despesa", tipus: "text" },
  { camp: "descripcio_compte", label: "Descripció del compte", tipus: "text" },
  { camp: "pis", label: "Pis / immoble", tipus: "text" },
  { camp: "base_imposable", label: "Base imposable", tipus: "import" },
  { camp: "iva", label: "IVA", tipus: "import" },
  { camp: "irpf", label: "IRPF", tipus: "import" },
];

const CAMPS_IMPORT = new Set<CampCorregible>(["base_imposable", "iva", "irpf"]);
const round2 = (n: number) => Math.round(n * 100) / 100;
type Valor = string | number;

export const labelCamp = (camp: CampCorregible) => CAMPS_CORREGIBLES.find(c => c.camp === camp)?.label ?? camp;

const igual = (camp: CampCorregible, a: Valor | undefined, b: Valor | undefined) =>
  CAMPS_IMPORT.has(camp) ? round2(Number(a) || 0) === round2(Number(b) || 0) : String(a ?? "").trim() === String(b ?? "").trim();

/** Cost total (base + IVA) and invoice total (cost − IRPF) from the amount fields, as the A3 importer does */
function recalcTotals<T extends Pick<Despesa, "base_imposable" | "iva" | "irpf" | "cost_total" | "total_factura">>(d: T): T {
  const cost_total = round2((d.base_imposable || 0) + (d.iva || 0));
  return { ...d, cost_total, total_factura: round2(cost_total - (d.irpf || 0)) };
}

/** Values of A3 for the given fields: the current ones, without the cents adjustment of the IVA */
function valorsA3(d: Despesa, camps: CampCorregible[]): Partial<Record<CampCorregible, Valor>> {
  const prev = d.correccio?.originals || {};
  const out: Partial<Record<CampCorregible, Valor>> = {};
  for (const c of camps) {
    if (c in prev) out[c] = prev[c];
    else if (c === "iva") out[c] = round2(d.iva - (d.ajust_a3 || 0));
    else out[c] = d[c];
  }
  return out;
}

/**
 * Applies a manual correction to a despesa. Only the fields that differ from A3 are kept as corrected;
 * when every field is back to its A3 value the correction disappears. Changing an amount recalculates
 * the cost total and the invoice total and drops the cents adjustment (the amounts are the user's now).
 */
export function corregirDespesa(
  d: Despesa,
  nous: Partial<Record<CampCorregible, Valor>>,
  meta: { usuari?: string; data: string; motiu?: string }
): Despesa {
  const camps = Array.from(new Set([...Object.keys(d.correccio?.valors || {}), ...Object.keys(nous)])) as CampCorregible[];
  const originals = valorsA3(d, camps);
  const valors: Partial<Record<CampCorregible, Valor>> = { ...(d.correccio?.valors || {}) };
  for (const [c, v] of Object.entries(nous) as [CampCorregible, Valor][]) valors[c] = CAMPS_IMPORT.has(c) ? round2(Number(v) || 0) : String(v ?? "").trim();
  for (const c of camps) {
    if (igual(c, valors[c], originals[c])) {
      delete valors[c];
      delete originals[c];
    }
  }
  const tocaImports = camps.some(c => CAMPS_IMPORT.has(c));
  let next: Despesa = { ...d };
  if (tocaImports && d.ajust_a3) {
    next.iva = round2(next.iva - d.ajust_a3);
    delete next.ajust_a3;
  }
  // Fields no longer corrected go back to their A3 value
  for (const c of Object.keys(d.correccio?.valors || {}) as CampCorregible[]) {
    if (!(c in valors) && c in (d.correccio?.originals || {})) (next as any)[c] = d.correccio!.originals[c];
  }
  for (const [c, v] of Object.entries(valors) as [CampCorregible, Valor][]) {
    (next as any)[c] = CAMPS_IMPORT.has(c) ? round2(Number(v) || 0) : String(v).trim();
  }
  if (tocaImports) next = recalcTotals(next);
  if (Object.keys(valors).length === 0) {
    delete next.correccio;
    return next;
  }
  next.correccio = { valors, originals, usuari: meta.usuari, data: meta.data, ...(meta.motiu ? { motiu: meta.motiu } : {}) };
  return next;
}

/** Back to the A3 values of every corrected field. */
export function desferCorreccio(d: Despesa): Despesa {
  if (!d.correccio) return d;
  const restore = Object.fromEntries(Object.keys(d.correccio.valors).map(c => [c, d.correccio!.originals[c as CampCorregible]]));
  return corregirDespesa(d, restore, { data: d.correccio.data });
}

/**
 * Applies again, on a despesa just read from A3, the correction it had in the app. The A3 values are
 * refreshed; canviA3 says whether A3 changed one of the corrected fields since the correction (then
 * someone should check whether the correction still applies).
 */
export function reaplicarCorreccio(fromA3: Despesa, correccio: CorreccioDespesa): { despesa: Despesa; canviA3: boolean } {
  const camps = Object.keys(correccio.valors) as CampCorregible[];
  const nousOriginals = valorsA3({ ...fromA3, correccio: undefined }, camps);
  const canviA3 = camps.some(c => !igual(c, nousOriginals[c], correccio.originals[c]));
  const despesa = corregirDespesa({ ...fromA3, correccio: undefined }, correccio.valors, correccio);
  return { despesa, canviA3 };
}

/** Text «field: A3 value → corrected value» of each corrected field, for tooltips and the change log. */
export function resumCorreccio(c: CorreccioDespesa | undefined): string[] {
  if (!c) return [];
  return (Object.keys(c.valors) as CampCorregible[]).map(k => {
    const fmt = (v: string | number | undefined) => (v === undefined ? "—" : k === "data_emissio" ? formatDateCa(String(v)) : v);
    return `${labelCamp(k)}: ${fmt(c.originals[k])} → ${fmt(c.valors[k])}`;
  });
}

/**
 * The despesa as A3 has it: without the manual correction nor the cents adjustment. Used to tell
 * whether A3 changed an invoice when it is uploaded again.
 */
export function despesaSegonsA3(d: Despesa): Despesa {
  let a3 = d.correccio ? desferCorreccio(d) : d;
  if (a3.ajust_a3) {
    const aj = a3.ajust_a3;
    a3 = { ...a3, iva: round2(a3.iva - aj), cost_total: round2(a3.cost_total - aj), total_factura: round2(a3.total_factura - aj) };
    delete a3.ajust_a3;
  }
  return a3;
}
