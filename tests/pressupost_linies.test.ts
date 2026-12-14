import { describe, expect, it } from "vitest";
import { comparativaPressupost, netejaLinies, parseImport } from "@/lib/pressupost_linies";
import { LiniaPressupost } from "@/lib/types";

const linia = (id: string, pressupost: number, partides: string[], extra: Partial<LiniaPressupost> = {}): LiniaPressupost => ({ id, nom: id, pressupost, partides, ...extra });

describe("comparativaPressupost", () => {
  it("suma l'imputat de les partides de cada categoria i en calcula la desviació", () => {
    const c = comparativaPressupost(
      [linia("Lloguers", 1000, ["DD_A"]), linia("Altres", 500, ["DD_B", "DD_C"])],
      new Map([["DD_A", 400.1], ["DD_B", 100], ["DD_C", 450]])
    );
    expect(c.files.map(f => [f.imputat, f.desviacio, f.pct])).toEqual([[400.1, -599.9, 40.01], [550, 50, 110]]);
    expect(c.pressupost).toBe(1500);
    expect(c.total).toBe(950.1);
    expect(c.desviacio).toBe(-549.9);
  });
  it("afegeix el justificat fora de la web (personal de RRHH)", () => {
    const c = comparativaPressupost([linia("Personal", 2000, [], { altres_fonts: true, import_altres: 1500.5 })], new Map());
    expect(c.files[0]).toMatchObject({ imputat: 0, altres: 1500.5, total: 1500.5, desviacio: -499.5 });
  });
  it("no compta dues vegades una partida que és a dues categories", () => {
    const c = comparativaPressupost([linia("A", 100, ["DD_A"]), linia("B", 100, ["DD_A"])], new Map([["DD_A", 80]]));
    expect(c.files[0].imputat).toBe(80);
    expect(c.files[1].imputat).toBe(0);
    expect(c.files[1].partidesRepetides).toEqual(["DD_A"]);
  });
  it("avisa de les partides imputades que no són a cap categoria", () => {
    const c = comparativaPressupost([linia("A", 100, ["DD_A"])], new Map([["DD_A", 10], ["DD_Z", 5], ["DD_ZERO", 0]]));
    expect(c.senseLinia).toEqual([{ partida_id: "DD_Z", imputat: 5 }]);
  });
  it("sense pressupost el percentatge és nul", () => {
    expect(comparativaPressupost([linia("A", 0, ["DD_A"])], new Map([["DD_A", 10]])).files[0].pct).toBeNull();
  });
});

describe("netejaLinies", () => {
  it("treu les línies sense nom, arrodoneix i fa els ids únics", () => {
    const r = netejaLinies([
      { id: "x", nom: "  Lloguer ", pressupost: 10.005, partides: ["DD_B", "DD_A", "DD_A"], grup: " " },
      { id: "x", nom: "Mobles", pressupost: 1, partides: [] },
      { id: "y", nom: "  ", pressupost: 5, partides: [] },
    ]);
    expect(r).toEqual([
      { id: "x", nom: "Lloguer", pressupost: 10.01, partides: ["DD_A", "DD_B"] },
      { id: "x_", nom: "Mobles", pressupost: 1, partides: [] },
    ]);
  });
});

describe("parseImport", () => {
  it("entén el format català i el decimal amb punt", () => {
    expect(parseImport("1.234,56")).toBe(1234.56);
    expect(parseImport("1234.5")).toBe(1234.5);
    expect(parseImport(" 2.000 € ")).toBe(2000);
    expect(parseImport("")).toBe(0);
    expect(parseImport("abc")).toBeNaN();
  });
});
