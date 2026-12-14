import { describe, expect, it } from "vitest";
import { aplicarAjustA3, desquadreOf, findDesquadresDocument, findFacturesRepartides, planAjustosA3 } from "@/lib/factures";

describe("desquadreOf", () => {
  it("gives the cents by which an invoice at 100% does not add up to its cost", () => {
    expect(desquadreOf({ cost_total: 121, percentatge_total: 100, import_total: 120.99 })).toBe(-0.01);
    expect(desquadreOf({ cost_total: 121, percentatge_total: 100, import_total: 121.02 })).toBe(0.02);
  });

  it("is 0 when it adds up, and for partial or exceeded invoices", () => {
    expect(desquadreOf({ cost_total: 121, percentatge_total: 100, import_total: 121 })).toBe(0);
    expect(desquadreOf({ cost_total: 121, percentatge_total: 100, import_total: 121.004 })).toBe(0);
    expect(desquadreOf({ cost_total: 121, percentatge_total: 50, import_total: 60.49 })).toBe(0);
    expect(desquadreOf({ cost_total: 121, percentatge_total: 110, import_total: 133.1 })).toBe(0);
  });

  it("keeps the sign of credit notes", () => {
    expect(desquadreOf({ cost_total: -50, percentatge_total: 100, import_total: -49.99 })).toBe(0.01);
  });

  it("detects the cents lost by rounded percentages close to 100% (99.99%, 3 × 33.33%)", () => {
    expect(desquadreOf({ cost_total: 100, percentatge_total: 99.99, import_total: 99.99 })).toBe(-0.01);
    expect(desquadreOf({ cost_total: 300, percentatge_total: 100.01, import_total: 300.03 })).toBe(0.03);
  });

  it("leaves out differences that are not cents (more than 1 €)", () => {
    expect(desquadreOf({ cost_total: 1000, percentatge_total: 99.8, import_total: 998 })).toBe(0);
  });
});

describe("findDesquadresDocument", () => {
  const d = (id: string, ndoc_a3: string, total_factura: number, total_document_a3?: number) => ({ id, ndoc_a3, total_factura, total_document_a3 });

  it("marks every despesa of an A3 document whose lines miss the document total by cents", () => {
    const m = findDesquadresDocument([d("a", "2026/1", 60.01, 120), d("b", "2026/1", 59.98, 120), d("c", "2026/2", 50, 50)]);
    expect(m.get("a")).toEqual({ total_document: 120, total_linies: 119.99, diferencia: -0.01 });
    expect(m.has("b")).toBe(true);
    expect(m.has("c")).toBe(false);
  });

  it("ignores documents without total, large differences and handles credit notes", () => {
    const m = findDesquadresDocument([d("a", "2026/1", 99.99), d("b", "2026/2", 500, 900), d("c", "2026/3", -20.01, -20)]);
    expect(m.has("a")).toBe(false);
    expect(m.has("b")).toBe(false);
    expect(m.get("c")?.diferencia).toBe(-0.01);
  });
});

describe("findFacturesRepartides", () => {
  const d = (id: string, partida_id: string, cost_total: number, over: object = {}) =>
    ({ id, ndoc_a3: "2026/10", factura: "F-1", partida_id, cost_total, total_factura: cost_total, ...over });

  it("joins the partides of the same invoice and gives the whole amount", () => {
    const found = findFacturesRepartides([d("A", "DD_PARAMENT", 500), d("B", "DD_MOBILIARI", 500), d("C", "DD_ALTRES", 80, { ndoc_a3: "2026/11" })]);
    expect(found.get("A")?.cost_total).toBe(1000);
    expect(found.get("B")?.parts.map(p => p.partida_id)).toEqual(["DD_PARAMENT", "DD_MOBILIARI"]);
    expect(found.has("C")).toBe(false);
  });

  it("ignores invoices with a single partida and despeses without A3 document", () => {
    expect(findFacturesRepartides([d("A", "DD_X", 1), d("B", "DD_X", 2)]).size).toBe(0);
    expect(findFacturesRepartides([d("A", "DD_X", 1, { ndoc_a3: "" }), d("B", "DD_Y", 2, { ndoc_a3: "" })]).size).toBe(0);
  });

  it("counts partides, not lines: several lines of a partida are added up", () => {
    const found = findFacturesRepartides([d("A", "DD_X", 100), d("B", "DD_X", 50), d("C", "DD_Y", 25)]);
    expect(found.get("A")?.parts).toEqual([
      { partida_id: "DD_X", cost_total: 150, total_factura: 150, despeses: 2 },
      { partida_id: "DD_Y", cost_total: 25, total_factura: 25, despeses: 1 },
    ]);
    expect(found.get("C")?.cost_total).toBe(175);
  });

  it("ignores lines without invoice number that only share the apunte (loan instalments)", () => {
    // Capital and interest of several loans in one apunte, without NDOC_A3 nor invoice
    const lines = [d("K1", "DD_PRESTEC", 604.23, { factura: "" }), d("I1", "DD_ARRENDAMIENTOS", 55.13, { factura: "" }), d("K2", "DD_PRESTEC", 659.16, { factura: "0" })];
    expect(findFacturesRepartides(lines).size).toBe(0);
  });

  it("tells apart invoices of the same document by invoice number", () => {
    expect(findFacturesRepartides([d("A", "DD_X", 1), d("B", "DD_Y", 2, { factura: "F-2" })]).size).toBe(0);
  });
});

describe("planAjustosA3 / aplicarAjustA3", () => {
  const d = (id: string, ndoc_a3: string, total_factura: number, total_document_a3?: number) =>
    ({ id, ndoc_a3, total_factura, total_document_a3, iva: 10, cost_total: total_factura, ajust_a3: undefined as number | undefined });

  it("puts the difference on the largest line of each selected document", () => {
    const despeses = [d("a", "2026/1", 20, 120.01), d("b", "2026/1", 100, 120.01), d("c", "2026/2", 50, 49.99), d("e", "2026/3", 10, 10)];
    expect(Array.from(planAjustosA3(despeses, ["a"]).entries())).toEqual([["b", 0.01]]);
    expect(Array.from(planAjustosA3(despeses, ["a", "c", "e"]).entries())).toEqual([["b", 0.01], ["c", -0.01]]);
  });

  it("adds the adjustment to IVA and totals, and the document then adds up", () => {
    const fixed = aplicarAjustA3(d("b", "2026/1", 100, 100.01), 0.01);
    expect(fixed).toMatchObject({ iva: 10.01, cost_total: 100.01, total_factura: 100.01, ajust_a3: 0.01 });
    expect(findDesquadresDocument([fixed]).size).toBe(0);
    expect(aplicarAjustA3(fixed, -0.01).ajust_a3).toBeUndefined();
  });
});
