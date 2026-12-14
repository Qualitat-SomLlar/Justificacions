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

  it("tells apart invoices of the same document by invoice number", () => {
    expect(findFacturesRepartides([d("A", "DD_X", 1), d("B", "DD_Y", 2, { factura: "F-2" })]).size).toBe(0);
  });
});
