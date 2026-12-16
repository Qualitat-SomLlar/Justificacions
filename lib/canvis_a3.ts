import { CanviA3, Despesa } from "./types";
import { formatDateCa } from "./periode";

type CampA3 =
  | "proveidor" | "cif" | "factura" | "data_emissio" | "data_pagament" | "pis"
  | "compte_despesa" | "descripcio_compte" | "descripcio_linia"
  | "base_imposable" | "iva" | "irpf" | "cost_total" | "total_factura";

/** Fields of A3 whose changes are kept for review, in the order they are shown */
export const CAMPS_A3: { camp: CampA3; label: string; tipus: "text" | "data" | "import" }[] = [
  { camp: "cost_total", label: "Cost total", tipus: "import" },
  { camp: "total_factura", label: "Total factura", tipus: "import" },
  { camp: "base_imposable", label: "Base imposable", tipus: "import" },
  { camp: "iva", label: "IVA", tipus: "import" },
  { camp: "irpf", label: "IRPF", tipus: "import" },
  { camp: "pis", label: "Pis / immoble", tipus: "text" },
  { camp: "proveidor", label: "Proveïdor", tipus: "text" },
  { camp: "cif", label: "CIF / NIF", tipus: "text" },
  { camp: "factura", label: "Núm. factura", tipus: "text" },
  { camp: "data_emissio", label: "Data emissió", tipus: "data" },
  { camp: "data_pagament", label: "Data pagament", tipus: "data" },
  { camp: "compte_despesa", label: "Compte de despesa", tipus: "text" },
  { camp: "descripcio_compte", label: "Descripció del compte", tipus: "text" },
  { camp: "descripcio_linia", label: "Concepte", tipus: "text" },
];

/** Not a field: A3 no longer has the invoice, but it has imputations */
export const CAMP_DESAPAREGUDA = "_desapareguda";

const TIPUS = new Map<string, "text" | "data" | "import">(CAMPS_A3.map(c => [c.camp, c.tipus]));
const LABELS = new Map<string, string>(CAMPS_A3.map(c => [c.camp, c.label]));

export const labelCampA3 = (camp: string) => (camp === CAMP_DESAPAREGUDA ? "Factura a l'A3" : LABELS.get(camp) ?? camp);

const text = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

function igual(camp: string, a: string | number, b: string | number): boolean {
  return TIPUS.get(camp) === "import" ? Math.abs((Number(a) || 0) - (Number(b) || 0)) <= 0.01 : text(a) === text(b);
}

/**
 * What A3 changed in an invoice: `abans` is the invoice as A3 had it in the last upload (without the
 * corrections made in the app, see despesaSegonsA3). Paying an invoice (the payment date appears)
 * is the normal course of every invoice, not a change to review.
 */
export function detectarCanvisA3(abans: Despesa, ara: Despesa, data: string): CanviA3[] {
  const canvis: CanviA3[] = [];
  for (const { camp, tipus } of CAMPS_A3) {
    // Not stored by older versions of the app: there is nothing to compare with
    if (abans[camp] === undefined) continue;
    const a = tipus === "import" ? Number(abans[camp]) || 0 : text(abans[camp]);
    const b = tipus === "import" ? Number(ara[camp]) || 0 : text(ara[camp]);
    if (igual(camp, a, b)) continue;
    if (camp === "data_pagament" && a === "") continue;
    canvis.push({ camp, abans: a, ara: b, data });
  }
  return canvis;
}

/**
 * Changes pending review after another upload: the first value stays (what the person last saw) and
 * a field that is back to it is no longer a change.
 */
export function acumularCanvisA3(pendents: CanviA3[] | undefined, nous: CanviA3[]): CanviA3[] {
  const byCamp = new Map((pendents || []).map(c => [c.camp, c]));
  for (const n of nous) {
    const abans = byCamp.get(n.camp)?.abans ?? n.abans;
    if (igual(n.camp, abans, n.ara)) byCamp.delete(n.camp);
    else byCamp.set(n.camp, { ...n, abans });
  }
  return Array.from(byCamp.values());
}

export function formatValorA3(camp: string, v: string | number): string {
  const tipus = TIPUS.get(camp);
  if (tipus === "import") return `${(Number(v) || 0).toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  if (v === "") return "(buit)";
  return tipus === "data" ? formatDateCa(String(v)) : String(v);
}

/** Text «field: before → now», for tooltips and the change log. */
export const resumCanvisA3 = (canvis: CanviA3[] | undefined): string[] =>
  (canvis || []).map(c => `${labelCampA3(c.camp)}: ${formatValorA3(c.camp, c.abans)} → ${formatValorA3(c.camp, c.ara)}`);

/** The invoice without its pending changes (reviewed). */
export function marcarRevisada<T extends { modificat_a3?: boolean; canvis_a3?: CanviA3[] }>(d: T): T {
  if (!d.modificat_a3 && !d.canvis_a3) return d;
  const next = { ...d, modificat_a3: false };
  delete next.canvis_a3;
  return next;
}
