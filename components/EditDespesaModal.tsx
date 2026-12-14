"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, RotateCcw, X } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { CampCorregible, Despesa } from "@/lib/types";
import { CAMPS_CORREGIBLES } from "@/lib/correccions";
import { parseImport } from "@/lib/pressupost_linies";

const fmtEur = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = (n: number) => Math.round(n * 100) / 100;

export default function EditDespesaModal({ despesa, onClose }: { despesa: Despesa; onClose: () => void }) {
  const { corregirDespesa, desferCorreccioDespesa, imputacions } = useJustificacions();
  const [form, setForm] = useState<Record<CampCorregible, string>>(() => {
    const f = {} as Record<CampCorregible, string>;
    for (const { camp, tipus } of CAMPS_CORREGIBLES) {
      const v = despesa[camp];
      f[camp] = tipus === "import" ? String(v ?? 0).replace(".", ",") : String(v ?? "");
    }
    return f;
  });
  const [motiu, setMotiu] = useState(despesa.correccio?.motiu || "");
  const [error, setError] = useState<string | null>(null);
  const originals = despesa.correccio?.originals || {};
  const teImputacions = imputacions.some(i => i.despesa_id === despesa.id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const imports = useMemo(() => {
    const base = parseImport(form.base_imposable);
    const iva = parseImport(form.iva);
    const irpf = parseImport(form.irpf);
    if ([base, iva, irpf].some(Number.isNaN)) return null;
    const cost = round2(base + iva);
    return { base, iva, irpf, cost, total: round2(cost - irpf) };
  }, [form.base_imposable, form.iva, form.irpf]);

  // Fields whose value differs from what the despesa has now
  const canvis = useMemo(() => {
    const out: Partial<Record<CampCorregible, string | number>> = {};
    for (const { camp, tipus } of CAMPS_CORREGIBLES) {
      if (tipus === "import") {
        const n = parseImport(form[camp]);
        if (!Number.isNaN(n) && round2(n) !== round2(Number(despesa[camp]) || 0)) out[camp] = round2(n);
      } else if (form[camp].trim() !== String(despesa[camp] ?? "").trim()) {
        out[camp] = form[camp].trim();
      }
    }
    return out;
  }, [form, despesa]);
  const numCanvis = Object.keys(canvis).length;

  const handleSave = () => {
    if (!imports) {
      setError("Algun import no és un número (fes servir, per exemple, 1.234,56).");
      return;
    }
    if (numCanvis === 0) {
      onClose();
      return;
    }
    if (!motiu.trim()) {
      setError("Indica el motiu de la correcció: quedarà a l'Historial de Canvis.");
      return;
    }
    if (!corregirDespesa(despesa.id, canvis, motiu)) {
      setError("No s'ha desat: l'aplicació és en mode només de consulta o hi ha un altre canvi pendent. Torna-ho a provar.");
      return;
    }
    onClose();
  };

  const handleUndo = () => {
    if (!window.confirm("Recuperar els valors d'A3 de tots els camps corregits d'aquesta despesa?")) return;
    if (!desferCorreccioDespesa(despesa.id)) {
      setError("No s'ha desat: l'aplicació és en mode només de consulta o hi ha un altre canvi pendent. Torna-ho a provar.");
      return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="edit-despesa-title">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between p-6 border-b border-slate-100">
          <div>
            <h3 id="edit-despesa-title" className="text-lg font-bold text-slate-900">Corregir despesa {despesa.ndoc_a3}</h3>
            <p className="text-xs text-slate-500 mt-1">
              La correcció es manté quan es torni a pujar A3, però A3 no es modifica: si la dada és errònia a la comptabilitat, cal corregir-la també a A3.
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg" aria-label="Tancar">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {CAMPS_CORREGIBLES.map(({ camp, label, tipus }) => {
              const original = originals[camp];
              return (
                <div key={camp} className={camp === "descripcio_linia" || camp === "proveidor" ? "sm:col-span-2" : ""}>
                  <label htmlFor={`edit-${camp}`} className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">{label}</label>
                  <input
                    id={`edit-${camp}`}
                    type={tipus === "data" ? "date" : "text"}
                    inputMode={tipus === "import" ? "decimal" : undefined}
                    value={form[camp]}
                    onChange={e => setForm(f => ({ ...f, [camp]: e.target.value }))}
                    className={`w-full mt-1 px-3 py-2 rounded-xl border text-sm ${tipus === "import" ? "text-right" : ""} ${camp in canvis ? "border-amber-400 bg-amber-50" : original !== undefined ? "border-violet-300 bg-violet-50" : "border-slate-300"}`}
                  />
                  {original !== undefined && (
                    <p className="text-[10px] text-violet-700 mt-0.5">A3: {tipus === "import" ? `${fmtEur(Number(original))} €` : String(original) || "—"}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-sm">
            <div>
              <span className="block text-[11px] font-bold text-slate-500 uppercase">Cost total (base + IVA)</span>
              <span className="font-bold text-slate-900">{imports ? `${fmtEur(imports.cost)} €` : "—"}</span>
              {imports && imports.cost !== despesa.cost_total && <span className="text-xs text-slate-500"> (abans {fmtEur(despesa.cost_total)} €)</span>}
            </div>
            <div>
              <span className="block text-[11px] font-bold text-slate-500 uppercase">Total factura (− IRPF)</span>
              <span className="font-bold text-slate-900">{imports ? `${fmtEur(imports.total)} €` : "—"}</span>
            </div>
          </div>

          {teImputacions && imports && imports.cost !== despesa.cost_total && (
            <p className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              Aquesta despesa té imputacions: es mantindran els percentatges i se'n recalcularan els imports amb el nou cost total.
            </p>
          )}
          {camposCompte(canvis) && (
            <p className="text-xs text-slate-600">
              Canviar el compte de despesa no canvia la partida: si cal, assigna-la amb «Assignar partida».
            </p>
          )}

          <div>
            <label htmlFor="edit-motiu" className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">Motiu de la correcció</label>
            <input
              id="edit-motiu"
              value={motiu}
              onChange={e => setMotiu(e.target.value)}
              placeholder="Ex.: factura rectificativa, error d'IVA a A3…"
              className="w-full mt-1 px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
        </div>

        <div className="flex flex-wrap justify-between gap-2 p-4 border-t border-slate-100">
          <div>
            {despesa.correccio && (
              <button onClick={handleUndo} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-violet-300 text-violet-700 hover:bg-violet-50 text-sm font-medium">
                <RotateCcw className="w-4 h-4" />
                Recuperar valors d&apos;A3
              </button>
            )}
          </div>
          <div className="flex gap-2">
            <button onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel·lar</button>
            <button onClick={handleSave} disabled={numCanvis === 0} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-semibold">
              Desar correcció{numCanvis > 0 ? ` (${numCanvis})` : ""}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const camposCompte = (c: Partial<Record<CampCorregible, unknown>>) => "compte_despesa" in c;
