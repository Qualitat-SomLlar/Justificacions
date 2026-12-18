import { describe, it, expect } from "vitest";
import { disponibleOf, estatFromPercent, importNoSubvencionable, pctNoSubvencionable } from "@/lib/sync_utils";

// Water invoice of 3 months, 1 month inside the funded period
const factura = (extra: object = {}) => ({ cost_total: 90, import_total: 0, percentatge_total: 0, ...extra });

describe("part no subvencionable", () => {
  it("is 0 when the invoice has none", () => {
    expect(pctNoSubvencionable(factura())).toBe(0);
    expect(importNoSubvencionable(factura())).toBe(0);
    expect(disponibleOf(factura())).toBe(90);
  });

  it("takes what the projects leave when together they reach 100%", () => {
    const d = factura({ import_total: 30, percentatge_total: 33.3333, no_subvencionable: { percentatge: 66.6667 } });
    expect(importNoSubvencionable(d)).toBe(60);
    expect(disponibleOf(d)).toBe(0);
  });

  it("is not pending: only what is neither imputed nor not eligible is", () => {
    const d = factura({ import_total: 30, percentatge_total: 33.3333, no_subvencionable: { percentatge: 50 } });
    expect(importNoSubvencionable(d)).toBe(45);
    expect(disponibleOf(d)).toBe(15);
  });

  it("projects + not eligible at 100% is a complete invoice", () => {
    expect(estatFromPercent(33.33 + 66.67)).toBe("completada");
  });
});
