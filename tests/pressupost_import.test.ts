import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { formulaRefs, learnConceptes, readPressupostFull } from "@/lib/pressupost_import";

const partidaOfSheet = (s: string) => (/^DD_/i.test(s) ? s : null);

describe("formulaRefs", () => {
  it("separa referències locals, d'altres fulls i externes", () => {
    const r = formulaRefs("C5+'DD_ARRENDAMIENTOS Y CÁNONES'!CG1376+DD_MOBLES!$H$20+[1]Full!A1");
    expect(r.local).toContain("C5");
    expect(r.remote.map(x => x.sheet)).toEqual(expect.arrayContaining(["DD_ARRENDAMIENTOS Y CÁNONES", "DD_MOBLES"]));
    expect(r.extern).toBe(true);
  });
  it("detecta imports escrits a mà dins la fórmula", () => {
    expect(formulaRefs("C5+1500").literals).toBe(true);
  });
});

/** Project sheet like the ones of the working Excel: concept rows on top, the funder's block below. */
function projectSheet(): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([
    [],
    [null, null, "Projecte de prova"],
    [null, "Lloguer pisos", 0],
    [null, "Mobles", 0],
    [null, "Subministraments", 0],
    [],
    [null, "Categoria", "IMPUTACIONS P. INTERN", "IMPUTACIÓ P. EXTERN", "DESVIACIONS", "DESPESA IMPUTADA A LA SUBVENCIÓ"],
    [null, "Despeses directes *"],
    [null, "Lloguers d'espais *", null, 1000, null, 0],
    [null, "Altres despeses corrents", null, 500.555, null, 0],
    [null, "Consums energètics", null, 300, null, 0],
    [null, "Personal propi", null, 2000, null, 0],
    [null, "Categoria buida", null, 0, null, 0],
    [null, "TOTAL", null, 3800.56],
  ]);
  ws["C3"] = { t: "n", v: 0, f: "'DD_ARRENDAMIENTOS'!CG10" };
  ws["C4"] = { t: "n", v: 0, f: "DD_MOBLES!H20" };
  ws["F9"] = { t: "n", v: 0, f: "C3" };
  ws["F10"] = { t: "n", v: 0, f: "C4" };
  ws["F11"] = { t: "n", v: 0, f: "C5" }; // concept row without formula: learnt from other sheets
  ws["F12"] = { t: "n", v: 0, f: "2000" }; // typed-in amount (RRHH)
  return ws;
}

describe("readPressupostFull", () => {
  it("llegeix les categories compromeses i les partides que segueixen les fórmules", () => {
    const conceptes = new Map([["subministraments", new Set(["DD_SUBMINISTRAMENTS"])]]);
    const ddColumns = (sheet: string, col: number) =>
      sheet === "DD_ARRENDAMIENTOS" && col === XLSX.utils.decode_col("CG") ? { codi: "PIRB26", financador: "DSCONVO", area: "PIRBCNES" } : null;
    const p = readPressupostFull("PIRB", projectSheet() as any, ddColumns, partidaOfSheet, conceptes)!;
    expect(p.titol).toBe("Projecte de prova");
    expect(p.columnes).toEqual([{ codi: "PIRB26", financador: "DSCONVO", area: "PIRBCNES" }]);
    expect(p.linies.map(l => [l.nom, l.grup, l.pressupost, l.partides, !!l.altres_fonts])).toEqual([
      ["Lloguers d'espais", "Despeses directes", 1000, ["DD_ARRENDAMIENTOS"], false],
      ["Altres despeses corrents", "Despeses directes", 500.56, ["DD_MOBLES"], false],
      ["Consums energètics", "Despeses directes", 300, ["DD_SUBMINISTRAMENTS"], false],
      ["Personal propi", "Despeses directes", 2000, [], true],
    ]);
    expect(p.total).toBe(3800.56);
  });
  it("retorna null si el full no té el bloc del finançador", () => {
    expect(readPressupostFull("X", XLSX.utils.aoa_to_sheet([["Res"]]) as any, () => null, partidaOfSheet)).toBeNull();
  });
});

describe("learnConceptes", () => {
  it("aprèn les partides de cada concepte dels fulls que ja les enllacen", () => {
    const m = learnConceptes([projectSheet() as any], partidaOfSheet);
    expect(Array.from(m.get("lloguerpisos") || [])).toEqual(["DD_ARRENDAMIENTOS"]);
    expect(m.has("subministraments")).toBe(false);
  });
});
