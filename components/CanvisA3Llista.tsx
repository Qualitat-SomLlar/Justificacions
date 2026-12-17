import { CanviA3, Despesa } from "@/lib/types";
import { formatValorA3, labelCampA3 } from "@/lib/canvis_a3";

type ValorsActuals = Pick<Despesa, "cost_total" | "total_factura" | "base_imposable">;

const IMPORTS_ACTUALS: { camp: keyof ValorsActuals; label: string }[] = [
  { camp: "cost_total", label: "Cost total" },
  { camp: "total_factura", label: "Total factura" },
  { camp: "base_imposable", label: "Base imposable" },
];

/**
 * What A3 changed in an invoice: field, previous value and current one.
 * Invoices flagged before the app kept the detail have no previous value: `actual` (the invoice)
 * lets the list show at least the current amounts.
 */
export default function CanvisA3Llista({ canvis, compacte = false, actual }: { canvis?: CanviA3[]; compacte?: boolean; actual?: ValorsActuals }) {
  const mida = compacte ? "text-[10px]" : "text-xs";
  if (!canvis?.length) {
    return (
      <div className={`font-sans font-normal space-y-0.5 ${mida}`}>
        <p className="text-amber-800" title="Aquesta factura es va marcar com a modificada abans que l'aplicació desés el valor anterior de cada camp (16/12/2026). El valor anterior no es pot recuperar des de l'aplicació.">
          Canvi d&apos;import detectat per una versió anterior: no consta el valor anterior.
        </p>
        {actual && (
          <ul className="text-slate-700">
            {IMPORTS_ACTUALS.map(({ camp, label }) => (
              <li key={camp}>
                <span className="font-semibold text-amber-900">{label} actual:</span>{" "}
                <span className="font-semibold text-slate-900">{formatValorA3(camp, actual[camp])}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  return (
    <ul className={`space-y-0.5 font-sans font-normal ${mida}`}>
      {canvis.map(c => (
        <li key={c.camp} className="text-slate-700">
          <span className="font-semibold text-amber-900">{labelCampA3(c.camp)}:</span>{" "}
          <span className="line-through text-slate-500">{formatValorA3(c.camp, c.abans)}</span>
          {" → "}
          <span className="font-semibold text-slate-900">{formatValorA3(c.camp, c.ara)}</span>
        </li>
      ))}
    </ul>
  );
}
