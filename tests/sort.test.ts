import { describe, it, expect } from "vitest";
import { compareText, sortPartides, sortProjectes } from "@/lib/sort";

describe("ordenació alfabètica dels desplegables", () => {
  it("ignora majúscules i accents i ordena els números de manera natural", () => {
    expect(["Èxit", "abc", "B10", "B2"].sort(compareText)).toEqual(["abc", "B2", "B10", "Èxit"]);
  });
  it("ordena partides pel codi", () => {
    expect(sortPartides([{ codi: "DD_TELEFONIA" }, { codi: "DD_AJUTS MONETARIS" }, { codi: "DD_ÀLTRES" }]).map(p => p.codi))
      .toEqual(["DD_AJUTS MONETARIS", "DD_ÀLTRES", "DD_TELEFONIA"]);
  });
  it("ordena projectes pel codi i, si coincideix, pel finançador", () => {
    const r = sortProjectes([{ codi: "SEIIR25", financador: "IFEGEN" }, { codi: "APROP22", financador: "IMSSBCN" }, { codi: "SEIIR25", financador: "FCAIXABK" }]);
    expect(r.map(p => `${p.codi}/${p.financador}`)).toEqual(["APROP22/IMSSBCN", "SEIIR25/FCAIXABK", "SEIIR25/IFEGEN"]);
  });
  it("no modifica l'array original", () => {
    const orig = [{ codi: "B" }, { codi: "A" }];
    sortPartides(orig);
    expect(orig[0].codi).toBe("B");
  });
});
