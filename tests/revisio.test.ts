import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { acumularCanvisA3, detectarCanvisA3, marcarRevisada, resumCanvisA3 } from "@/lib/canvis_a3";
import { exportJustificacionsExcel } from "@/lib/exporter";
import { findTotalsFactura } from "@/lib/factures";
import { buildImputacions, conservarRevisions, recalcImputacionsForTotals } from "@/lib/imputacions";
import { planImportacio } from "@/lib/imputacions_import";
import { buildInformeProjecte, exerciciInforme, foraPeriodePerProjecte } from "@/lib/informes";
import { potEditar, readPermisos, validarEditors } from "@/lib/permisos";
import { idsPresentats, importActualitzat, presentatsAfectats } from "@/lib/presentada";
import { Despesa, Imputacio, Partida, Projecte } from "@/lib/types";

const despesa = (over: Partial<Despesa>): Despesa => ({
  id: "D1", numapunte: "1", ndoc_a3: "2026/1", financador: "", area: "", projecte_a3: "", pis: "PIS1",
  compte_despesa: "629000000", descripcio_compte: "Serveis", proveidor: "Prov", cif: "B1", factura: "F-1",
  data_emissio: "2026-03-01", data_pagament: "", descripcio_linia: "Concepte", any_fiscal: 2026,
  base_imposable: 100, iva: 0, irpf: 0, cost_total: 100, total_factura: 100, partida_id: "DD_A",
  estat: "pendent", percentatge_total: 0, import_total: 0, ...over,
});
const imp = (despesa_id: string, projecte_id: string, percentatge: number, importe: number, over: Partial<Imputacio> = {}): Imputacio => ({
  id: `${despesa_id}_${projecte_id}`, despesa_id, projecte_id, percentatge, import: importe, data_actualitzacio: "2026-01-01", ...over,
});
const projecte = (over: Partial<Projecte> = {}): Projecte => ({
  id: "P1", codi: "P1", nom: "P1", financador: "F", area: "A", dates_text: "01/01/2026-31/12/2026", actiu: true, ...over,
});
const partides: Partida[] = [{ id: "DD_A", codi: "DD_A", nom: "A" }, { id: "DD_B", codi: "DD_B", nom: "B" }];

describe("canvis de l'A3", () => {
  it("detects changes of flat, supplier, dates, account and concept, not only amounts", () => {
    const abans = despesa({});
    const ara = despesa({ pis: "PIS2", proveidor: "Altre", data_emissio: "2026-03-02", compte_despesa: "621000000", descripcio_linia: "Nou", cost_total: 120 });
    expect(detectarCanvisA3(abans, ara, "t").map(c => c.camp)).toEqual(["cost_total", "pis", "proveidor", "data_emissio", "compte_despesa", "descripcio_linia"]);
  });

  it("ignores spaces, cents of rounding, the first payment date and fields never stored", () => {
    const abans = { ...despesa({}), descripcio_compte: undefined } as unknown as Despesa;
    expect(detectarCanvisA3(abans, despesa({ proveidor: " Prov ", cost_total: 100.005, data_pagament: "2026-04-01" }), "t")).toEqual([]);
    expect(detectarCanvisA3(despesa({ data_pagament: "2026-04-01" }), despesa({ data_pagament: "2026-05-01" }), "t")).toHaveLength(1);
  });

  it("keeps the value last seen across uploads and drops a change that is undone", () => {
    const primer = detectarCanvisA3(despesa({}), despesa({ cost_total: 120 }), "t1");
    const segon = acumularCanvisA3(primer, detectarCanvisA3(despesa({ cost_total: 120 }), despesa({ cost_total: 150 }), "t2"));
    expect(segon).toEqual([{ camp: "cost_total", abans: 100, ara: 150, data: "t2" }]);
    expect(acumularCanvisA3(segon, detectarCanvisA3(despesa({ cost_total: 150 }), despesa({}), "t3"))).toEqual([]);
  });

  it("shows the old and the new value", () => {
    expect(resumCanvisA3([{ camp: "pis", abans: "", ara: "PIS2", data: "t" }])).toEqual(["Pis / immoble: (buit) → PIS2"]);
    expect(resumCanvisA3([{ camp: "data_emissio", abans: "2026-03-01", ara: "2026-03-02", data: "t" }])[0]).toContain("01/03/2026 → 02/03/2026");
  });

  it("a reviewed invoice has nothing pending", () => {
    const d = marcarRevisada(despesa({ modificat_a3: true, canvis_a3: [{ camp: "pis", abans: "a", ara: "b", data: "t" }] }));
    expect(d.modificat_a3).toBe(false);
    expect("canvis_a3" in d).toBe(false);
  });
});

describe("justificació presentada", () => {
  const presentats = idsPresentats([projecte({ justificacio_presentada: { data: "t" } }), projecte({ id: "P2" })]);

  it("tells which submitted projects a change touches", () => {
    const prev = [imp("D1", "P1", 50, 50), imp("D1", "P2", 50, 50)];
    expect(presentatsAfectats(prev, [prev[0], imp("D1", "P2", 10, 10)], presentats)).toEqual([]);
    expect(presentatsAfectats(prev, [imp("D1", "P1", 50, 49), prev[1]], presentats)).toEqual(["P1"]);
    expect(presentatsAfectats(prev, [prev[1]], presentats)).toEqual(["P1"]);
    expect(presentatsAfectats(prev, [...prev, imp("D2", "P1", 1, 1)], presentats)).toEqual(["P1"]);
    expect(presentatsAfectats(prev, [{ ...prev[0], observacions: "nota" }, prev[1]], presentats)).toEqual([]);
  });

  it("an A3 upload doesn't move its amounts, only those of the other projects", () => {
    const res = recalcImputacionsForTotals([imp("D1", "P1", 50, 50), imp("D1", "P2", 50, 50)], new Map([["D1", 200]]), "t", presentats)!;
    expect(res.map(i => i.import)).toEqual([50, 100]);
    expect(importActualitzat(res[0], despesa({ cost_total: 200 }))).toBe(100);
    expect(importActualitzat(res[1], despesa({ cost_total: 200 }))).toBeNull();
  });
});

describe("imputar una factura amb un projecte presentat", () => {
  const meta = { now: "t" };
  const files = [{ projecte_id: "P1", percentatge: 50, import: 371.5 }, { projecte_id: "P2", percentatge: 50, import: 400 }];

  it("doesn't move to another project what A3 added after submitting", () => {
    expect(buildImputacions("D1", 800, files, meta, new Set(["P1"])).map(i => i.import)).toEqual([371.5, 400]);
  });

  it("still closes the cents", () => {
    const cents = [{ projecte_id: "P1", percentatge: 50, import: 5.01 }, { projecte_id: "P2", percentatge: 50, import: 5.01 }];
    expect(buildImputacions("D1", 10.01, cents, meta, new Set(["P1"])).map(i => i.import)).toEqual([5.01, 5]);
  });
});

describe("total de la factura repartida", () => {
  const despeses = [despesa({ id: "A", total_factura: 60, cost_total: 60 }), despesa({ id: "B", total_factura: 40, cost_total: 40, partida_id: "DD_B" }), despesa({ id: "C", ndoc_a3: "2026/2" })];

  it("gives the whole invoice in each of its parts", () => {
    expect(Object.fromEntries(findTotalsFactura(despeses))).toEqual({ A: 100, B: 100 });
  });

  it("the report and the general export keep it apart from the cost of the partida", () => {
    const fila = buildInformeProjecte(projecte(), despeses, [imp("A", "P1", 100, 60)], partides).files[0];
    expect(fila).toMatchObject({ total_factura: 100, repartida: true });
    expect(fila.despesa.cost_total).toBe(60);

    const wb = XLSX.read(exportJustificacionsExcel(despeses, [imp("A", "P1", 100, 60)], [projecte()], partides, 2026), { type: "array" });
    const files = XLSX.utils.sheet_to_json<any[]>(wb.Sheets["DD_A"], { header: 1, range: 0 });
    const cap = files.find(r => r.includes("TOTAL FACTURA COMPLETA"))!;
    const a = files.find(r => r.includes("2026/1"))!;
    expect(a[cap.indexOf("TOTAL FACTURA COMPLETA")]).toBe(100);
    expect(a[cap.indexOf("TOTAL FACTURA")]).toBe(60);
  });
});

describe("factures d'un altre exercici i fora de període", () => {
  it("the audit invoiced the year after goes in the report of the project's year, and only there", () => {
    const p = projecte();
    const y2026 = { exercici: 2026, despeses: [despesa({ id: "A" })], imputacions: [imp("A", "P1", 100, 100)] };
    const y2027 = { exercici: 2027, despeses: [despesa({ id: "AUD", ndoc_a3: "2027/1", data_emissio: "2027-02-01" })], imputacions: [imp("AUD", "P1", 100, 100)] };
    const r = buildInformeProjecte(p, y2026.despeses, y2026.imputacions, partides, 2026, [y2027]);
    expect(r.files.map(f => [f.despesa.id, f.exercici])).toEqual([["A", 2026], ["AUD", 2027]]);
    expect(r.altresExercicis).toEqual({ count: 1, total: 100 });
    expect(r.total).toBe(200);
  });

  it("a project of several years doesn't mix them", () => {
    const periode = { from: "2025-07-01", to: "2026-12-31" };
    expect([2024, 2025, 2026, 2027].map(y => exerciciInforme(periode, y))).toEqual([2025, 2025, 2026, 2026]);
  });

  it("a reviewed warning stops counting, until the date or the period change", () => {
    const d = despesa({ data_emissio: "2027-02-01" });
    const i = imp("D1", "P1", 100, 100, { fora_periode_revisat: { data: "t", data_emissio: d.data_emissio, dates_text: projecte().dates_text } });
    expect(buildInformeProjecte(projecte(), [d], [i], partides).foraPeriode).toEqual({ count: 1, total: 100, pendents: 0 });
    expect(foraPeriodePerProjecte([projecte()], [d], [i])).toHaveLength(0);
    expect(foraPeriodePerProjecte([projecte()], [{ ...d, data_emissio: "2027-03-01" }], [i])).toHaveLength(1);
    expect(foraPeriodePerProjecte([projecte({ dates_text: "01/01/2026-30/06/2026" })], [d], [i])).toHaveLength(1);
    expect(conservarRevisions([i], [imp("D1", "P1", 50, 50)])[0].fora_periode_revisat).toBeDefined();
  });
});

describe("cost del fitxer de treball diferent del de l'A3", () => {
  const fila = { full: "DD_A", fila: 8, numapunte: "", ndoc_a3: "2026/1", factura: "", pis: "", cost_total: 836, percentatges: { K1: 1 } };
  const d = despesa({ cost_total: 743, total_factura: 743 });

  it("reports both costs", () => {
    expect(planImportacio({ files: [fila] }, [d], [], { K1: "P1" }).canvis[0]).toMatchObject({ costDiferent: true, costFitxer: 836 });
  });

  it("with the percentages of the file it can't impute more than the invoice", () => {
    const c = planImportacio({ files: [fila] }, [d], [], { K1: "P1" }, "percentatge").canvis[0];
    expect(c.allocations).toEqual([{ projecte_id: "P1", import: 743, percentatge: 100 }]);
  });

  it("keeping the amounts of the file exceeds 100%", () => {
    const c = planImportacio({ files: [fila] }, [d], [], { K1: "P1" }, "import").canvis[0];
    expect(c.allocations[0].import).toBe(836);
    expect(c.allocations[0].percentatge).toBeGreaterThan(100);
  });
});

describe("permisos", () => {
  it("without a list everyone edits; with one, only its accounts", () => {
    expect(potEditar("a@x.cat", null)).toBe(true);
    const p = readPermisos({ editors: [" A@x.cat ", "a@x.cat"] });
    expect(p!.editors).toEqual(["a@x.cat"]);
    expect(potEditar("A@X.cat", p)).toBe(true);
    expect(potEditar("b@x.cat", p)).toBe(false);
    expect(readPermisos({ editors: [] })).toBeNull();
  });

  it("nobody can leave themselves out or add accounts without access", () => {
    const permes = (e: string) => e.endsWith("@x.cat");
    expect(validarEditors(["b@x.cat"], "a@x.cat", permes)).toContain("El teu compte");
    expect(validarEditors(["a@x.cat", "b@y.cat"], "a@x.cat", permes)).toContain("b@y.cat");
    expect(validarEditors(["a@x.cat"], "a@x.cat", permes)).toBeNull();
  });
});
