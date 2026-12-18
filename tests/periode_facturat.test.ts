import { describe, it, expect } from "vitest";
import { extreurePeriodeFacturat, suggerimentPeriode, suggerimentsPendents } from "@/lib/periode_facturat";

describe("extreurePeriodeFacturat", () => {
  it("reads the usual A3 formats", () => {
    expect(extreurePeriodeFacturat("AIGUA PIS 01-11-25 a 31-01-26")).toEqual({ desde: "2025-11-01", fins: "2026-01-31" });
    expect(extreurePeriodeFacturat("LLUM 01-11-25 al 30-11-25")).toEqual({ desde: "2025-11-01", fins: "2025-11-30" });
    expect(extreurePeriodeFacturat("ASSEGURANÇA 15/03/26 - 14/03/27")).toEqual({ desde: "2026-03-15", fins: "2027-03-14" });
    expect(extreurePeriodeFacturat("GAS 01-11-25-31-12-25")).toEqual({ desde: "2025-11-01", fins: "2025-12-31" });
    expect(extreurePeriodeFacturat("GAS 01-11-2025 a 31-12-2025")).toEqual({ desde: "2025-11-01", fins: "2025-12-31" });
  });

  it("joins consecutive periods of several lines", () => {
    expect(extreurePeriodeFacturat("LLUM 01-01-26 a 31-01-26 // LLUM 01-02-26 a 28-02-26")).toEqual({ desde: "2026-01-01", fins: "2026-02-28" });
  });

  it("ignores single dates, inverted or impossible ranges and plain numbers", () => {
    expect(extreurePeriodeFacturat("REBUT 01-03-26")).toBeNull();
    expect(extreurePeriodeFacturat("LLUM 31-01-26 a 01-11-25")).toBeNull();
    expect(extreurePeriodeFacturat("LLUM 31-02-26 a 31-03-26")).toBeNull();
    expect(extreurePeriodeFacturat("POLISSA 2026")).toBeNull();
    expect(extreurePeriodeFacturat("")).toBeNull();
  });
});

describe("suggerimentPeriode", () => {
  const projecte = { from: "2026-01-01", to: "2026-12-31" };

  it("gives the share of days inside the project's period", () => {
    // Nov + Dec 2025 (61 days) outside, Jan 2026 (31 days) inside
    const s = suggerimentPeriode({ desde: "2025-11-01", fins: "2026-01-31" }, projecte)!;
    expect(s.diesTotal).toBe(92);
    expect(s.diesDins).toBe(31);
    expect(s.pctDins).toBeCloseTo(33.6957, 4);
  });

  it("is 0% when the billed period is entirely outside", () => {
    expect(suggerimentPeriode({ desde: "2025-10-01", fins: "2025-12-31" }, projecte)!.pctDins).toBe(0);
  });

  it("suggests nothing when it is entirely inside or a period is unknown", () => {
    expect(suggerimentPeriode({ desde: "2026-02-01", fins: "2026-04-30" }, projecte)).toBeNull();
    expect(suggerimentPeriode(null, projecte)).toBeNull();
    expect(suggerimentPeriode({ desde: "2026-02-01", fins: "2026-04-30" }, null)).toBeNull();
  });
});

describe("suggerimentsPendents", () => {
  const projecte = { id: "P1", codi: "P1", nom: "", financador: "", area: "", dates_text: "01/01/2026-31/12/2026", actiu: true };
  const projectes = new Map([["P1", projecte]]);
  const imp = { id: "i1", despesa_id: "D1", projecte_id: "P1", percentatge: 100, import: 90, data_actualitzacio: "t" };
  const despesa = { id: "D1", descripcio_linia: "AIGUA 01-11-25 a 31-01-26" };

  it("lists the imputed projects whose period leaves part of the billed period out", () => {
    const r = suggerimentsPendents(despesa, [imp], projectes);
    expect(r).toHaveLength(1);
    expect(r[0].suggeriment.diesDins).toBe(31);
  });

  it("is empty once reviewed for the same billed period, and back if the period changes", () => {
    const revisada = { ...despesa, periode_facturat_revisat: { desde: "2025-11-01", fins: "2026-01-31", data: "t" } };
    expect(suggerimentsPendents(revisada, [imp], projectes)).toHaveLength(0);
    expect(suggerimentsPendents({ ...revisada, descripcio_linia: "AIGUA 01-10-25 a 31-01-26" }, [imp], projectes)).toHaveLength(1);
  });

  it("is empty without imputations or when the billed period is inside", () => {
    expect(suggerimentsPendents(despesa, [], projectes)).toHaveLength(0);
    expect(suggerimentsPendents({ ...despesa, descripcio_linia: "AIGUA 01-02-26 a 30-04-26" }, [imp], projectes)).toHaveLength(0);
  });
});
