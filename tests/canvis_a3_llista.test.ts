import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import CanvisA3Llista from "@/components/CanvisA3Llista";

const html = (props: Parameters<typeof CanvisA3Llista>[0]) => renderToStaticMarkup(createElement(CanvisA3Llista, props));

describe("CanvisA3Llista", () => {
  it("shows each change with its previous and current value", () => {
    const out = html({ canvis: [{ camp: "cost_total", abans: 100, ara: 121.5, data: "2026-12-17" }] });
    expect(out).toContain("Cost total:");
    expect(out).toContain("100,00 €");
    expect(out).toContain("121,50 €");
  });

  it("without detail, says the previous value was not kept and shows the current amounts", () => {
    const out = html({ canvis: undefined, actual: { cost_total: 1210, total_factura: 1210, base_imposable: 1000 } });
    expect(out).toContain("no consta el valor anterior");
    expect(out).toContain("Cost total actual:");
    expect(out).toContain("1.210,00 €");
    expect(out).toContain("Base imposable actual:");
    expect(out).toContain("1.000,00 €");
  });
});
