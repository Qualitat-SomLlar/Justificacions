import { CanviA3 } from "@/lib/types";
import { formatValorA3, labelCampA3 } from "@/lib/canvis_a3";

/** What A3 changed in an invoice: field, previous value and current one. */
export default function CanvisA3Llista({ canvis, compacte = false }: { canvis?: CanviA3[]; compacte?: boolean }) {
  if (!canvis?.length) {
    return <p className={`text-amber-800 font-sans ${compacte ? "text-[10px]" : "text-xs"}`}>Canvi d&apos;import detectat abans que es guardés el detall.</p>;
  }
  return (
    <ul className={`space-y-0.5 font-sans font-normal ${compacte ? "text-[10px]" : "text-xs"}`}>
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
