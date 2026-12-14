import { describe, expect, it } from "vitest";
import { desquadreOf, findFacturesRepartides } from "@/lib/factures";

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
