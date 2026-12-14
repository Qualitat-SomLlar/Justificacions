import { describe, expect, it } from "vitest";
import { corregirDespesa, desferCorreccio, reaplicarCorreccio, resumCorreccio } from "@/lib/correccions";
import { Despesa } from "@/lib/types";

const base: Despesa = {
  id: "d1", numapunte: "1", ndoc_a3: "2026/1", financador: "", area: "", projecte_a3: "", pis: "AL225",
  compte_despesa: "628000000", descripcio_compte: "Subministraments", proveidor: "PROVEIDOR SA", cif: "B00000000",
  factura: "F-1", data_emissio: "2026-03-01", data_pagament: "", descripcio_linia: "Llum", any_fiscal: 2026,
  base_imposable: 100, iva: 21, irpf: 0, cost_total: 121, total_factura: 121, partida_id: "DD_SUBMINISTRAMENTS PISOS",
  estat: "pendent", percentatge_total: 0, import_total: 0,
};
const meta = { usuari: "u", data: "2026-12-14T00:00:00Z", motiu: "Factura rectificada" };

describe("corregirDespesa", () => {
  it("corregeix imports i recalcula el cost i el total de la factura", () => {
    const d = corregirDespesa(base, { iva: 10.5, irpf: 15 }, meta);
    expect(d).toMatchObject({ iva: 10.5, irpf: 15, cost_total: 110.5, total_factura: 95.5 });
    expect(d.correccio).toMatchObject({ valors: { iva: 10.5, irpf: 15 }, originals: { iva: 21, irpf: 0 }, motiu: "Factura rectificada" });
  });

  it("corregeix camps de text sense tocar els imports", () => {
    const d = corregirDespesa(base, { compte_despesa: " 622000003 " }, meta);
    expect(d.compte_despesa).toBe("622000003");
    expect(d.cost_total).toBe(121);
    expect(resumCorreccio(d.correccio)).toEqual(["Compte de despesa: 628000000 → 622000003"]);
  });

  it("no desa com a correcció un valor igual al d'A3, i tornar-hi treu la correcció", () => {
    expect(corregirDespesa(base, { iva: 21 }, meta).correccio).toBeUndefined();
    const d = corregirDespesa(base, { iva: 10 }, meta);
    const tornada = corregirDespesa(d, { iva: 21 }, meta);
    expect(tornada).toMatchObject({ iva: 21, cost_total: 121 });
    expect(tornada.correccio).toBeUndefined();
  });

  it("en corregir imports treu l'ajust de cèntims d'A3", () => {
    const ajustada = { ...base, iva: 21.01, cost_total: 121.01, total_factura: 121.01, ajust_a3: 0.01 };
    const d = corregirDespesa(ajustada, { base_imposable: 200 }, meta);
    expect(d).toMatchObject({ base_imposable: 200, iva: 21, cost_total: 221 });
    expect(d.ajust_a3).toBeUndefined();
  });
});

describe("desferCorreccio", () => {
  it("torna als valors d'A3", () => {
    const d = desferCorreccio(corregirDespesa(base, { iva: 10, proveidor: "ALTRE" }, meta));
    expect(d).toMatchObject({ iva: 21, cost_total: 121, proveidor: "PROVEIDOR SA" });
    expect(d.correccio).toBeUndefined();
  });
});

describe("reaplicarCorreccio", () => {
  it("manté la correcció en tornar a pujar A3 i avisa si A3 ha canviat el camp", () => {
    const corregida = corregirDespesa(base, { iva: 10 }, meta);
    const igual = reaplicarCorreccio(base, corregida.correccio!);
    expect(igual.despesa).toMatchObject({ iva: 10, cost_total: 110 });
    expect(igual.canviA3).toBe(false);
    const canviada = reaplicarCorreccio({ ...base, iva: 20, cost_total: 120, total_factura: 120 }, corregida.correccio!);
    expect(canviada.canviA3).toBe(true);
    expect(canviada.despesa.correccio?.originals.iva).toBe(20);
  });
});
