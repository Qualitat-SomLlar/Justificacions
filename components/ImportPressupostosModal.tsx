"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, FileSpreadsheet, Loader2, UploadCloud, X } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { FitxerPressupostos, readPressupostos } from "@/lib/pressupost_import";
import { suggestProjectes } from "@/lib/imputacions_import";
import { sortProjectes } from "@/lib/sort";

const fmt = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const yieldToBrowser = () => new Promise<void>(resolve => setTimeout(resolve, 50));

export default function ImportPressupostosModal({ onClose }: { onClose: () => void }) {
  const { projectes, partides, setPressupostos } = useJustificacions();
  const [fileName, setFileName] = useState("");
  const [fitxer, setFitxer] = useState<FitxerPressupostos | null>(null);
  // sheet -> project id ("" = do not import)
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const projectesOrdenats = useMemo(() => sortProjectes(projectes), [projectes]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !isReading && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, isReading]);

  const handleFile = async (file: File) => {
    if (!/\.(xlsx|xlsm|xls)$/i.test(file.name)) {
      setError("El fitxer ha de ser un Excel (.xlsx, .xlsm o .xls).");
      return;
    }
    setError(null);
    setDone(null);
    setIsReading(true);
    setFileName(file.name);
    await yieldToBrowser();
    try {
      const result = readPressupostos(new Uint8Array(await file.arrayBuffer()), partides.map(p => p.id));
      if (result.fulls.length === 0) {
        setError("No s'ha trobat cap pestanya de projecte amb el bloc «SEGUIMENT IMPUTACIÓ … P. EXTERN».");
        setFitxer(null);
        return;
      }
      // Suggested project: the most referenced DD_ column of each sheet
      const initial: Record<string, string> = {};
      for (const f of result.fulls) {
        const c = f.columnes[0];
        if (!c) continue;
        const key = `${c.codi}|${c.financador}|${c.area}`;
        const s = suggestProjectes([{ key, ...c, files: 0 }], projectes);
        if (s[key]) initial[f.full] = s[key];
      }
      setMapping(initial);
      setFitxer(result);
    } catch (e: any) {
      console.error(e);
      setError(`No s'ha pogut llegir el fitxer: ${e?.message || e}`);
    } finally {
      setIsReading(false);
    }
  };

  const seleccionats = fitxer ? fitxer.fulls.filter(f => mapping[f.full]) : [];
  const repetits = useMemo(() => {
    const count = new Map<string, number>();
    seleccionats.forEach(f => count.set(mapping[f.full], (count.get(mapping[f.full]) || 0) + 1));
    return new Set(Array.from(count.entries()).filter(([, n]) => n > 1).map(([id]) => id));
  }, [seleccionats, mapping]);
  const ambPressupost = seleccionats.filter(f => (projectes.find(p => p.id === mapping[f.full])?.pressupost_linies || []).length > 0);

  const handleApply = () => {
    if (!fitxer || seleccionats.length === 0 || repetits.size > 0) return;
    const saved = setPressupostos(
      seleccionats.map(f => ({ projecte_id: mapping[f.full], linies: f.linies })),
      `Importat de ${fileName}`
    );
    if (saved === 0) {
      setError("No s'ha desat cap pressupost: l'aplicació és en mode només de consulta o hi ha un altre canvi pendent. Torna-ho a provar.");
      return;
    }
    setDone(`S'han desat els pressupostos de ${saved} projectes. Revisa'ls a Informes: les categories sense partides cal completar-les a mà.`);
    setFitxer(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="import-pressupostos-title">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-5xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between p-6 border-b border-slate-100">
          <div>
            <h3 id="import-pressupostos-title" className="text-lg font-bold text-slate-900">Importar pressupostos de l&apos;Excel de treball</h3>
            <p className="text-xs text-slate-500 mt-1">
              De cada pestanya de projecte es llegeix el bloc «SEGUIMENT IMPUTACIÓ … P. EXTERN»: l&apos;import compromès amb el finançador per categoria
              i, seguint les fórmules, les partides que hi compten.
            </p>
          </div>
          <button onClick={onClose} disabled={isReading} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg" aria-label="Tancar">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          {done && (
            <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm flex items-start space-x-2">
              <CheckCircle2 className="w-5 h-5 flex-shrink-0" />
              <span>{done}</span>
            </div>
          )}

          {!fitxer && (
            <div
              onClick={() => !isReading && fileInputRef.current?.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f && !isReading) void handleFile(f);
              }}
              className="border-2 border-dashed border-slate-300 hover:border-emerald-400 rounded-2xl p-10 text-center cursor-pointer transition-colors"
            >
              <div className="flex flex-col items-center space-y-2 text-slate-600">
                {isReading ? <Loader2 className="w-8 h-8 animate-spin text-emerald-600" /> : <UploadCloud className="w-8 h-8 text-emerald-600" />}
                <span className="text-sm font-medium">{isReading ? `Llegint ${fileName}… (pot trigar uns segons)` : "Arrossega l'Excel de treball o fes clic per triar-lo"}</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xlsm,.xls"
                className="hidden"
                onChange={e => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          )}

          {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}

          {fitxer && (
            <>
              <div className="flex items-center space-x-2 text-sm text-slate-700">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span className="font-semibold">{fileName}</span>
                <span className="text-slate-400">· {fitxer.fulls.length} pestanyes amb pressupost</span>
                <button onClick={() => { setFitxer(null); setFileName(""); }} className="ml-auto text-xs text-slate-500 hover:text-slate-800 underline">
                  Canviar de fitxer
                </button>
              </div>
              <p className="text-xs text-slate-500">
                S&apos;ha proposat el projecte de cada pestanya segons la columna de les fulles DD_ que suma. Les que no en tenen, tria-les tu o deixa-les sense importar.
              </p>
              <div className="max-h-[50vh] overflow-y-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr className="text-left text-slate-500">
                      <th className="py-2 px-3">Pestanya</th>
                      <th className="py-2 px-3 text-right">Categories</th>
                      <th className="py-2 px-3 text-right">Pressupost</th>
                      <th className="py-2 px-3">Projecte de la web</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fitxer.fulls.map(f => {
                      const sense = f.linies.filter(l => l.partides.length === 0).length;
                      const pid = mapping[f.full] || "";
                      return (
                        <tr key={f.full} className={pid && repetits.has(pid) ? "bg-rose-50" : pid ? "" : "bg-slate-50/60"}>
                          <td className="py-1.5 px-3">
                            <span className="font-semibold text-slate-800">{f.full}</span>
                            {f.titol !== f.full && <span className="block text-[10px] text-slate-500">{f.titol}</span>}
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            {f.linies.length}
                            {sense > 0 && <span className="block text-[10px] text-amber-700">{sense} sense partides</span>}
                          </td>
                          <td className="py-1.5 px-3 text-right font-semibold">{fmt(f.total)} €</td>
                          <td className="py-1.5 px-3">
                            <select
                              value={pid}
                              onChange={e => setMapping(m => ({ ...m, [f.full]: e.target.value }))}
                              className="w-full max-w-xs px-2 py-1 rounded-lg border border-slate-300 text-xs"
                            >
                              <option value="">— No importar —</option>
                              {projectesOrdenats.map(p => (
                                <option key={p.id} value={p.id}>{p.codi} ({p.financador || "-"}/{p.area || "-"}){p.actiu ? "" : " · tancat"}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {repetits.size > 0 && (
                <p className="text-xs font-semibold text-rose-700">Hi ha projectes triats per a més d&apos;una pestanya: cada projecte només pot rebre un pressupost.</p>
              )}
              {ambPressupost.length > 0 && (
                <p className="text-xs font-semibold text-amber-700">
                  {ambPressupost.length} dels projectes triats ja tenen pressupost per línies: se substituirà pel de l&apos;Excel.
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-slate-100">
          <button onClick={onClose} disabled={isReading} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50">Tancar</button>
          {fitxer && (
            <button
              onClick={handleApply}
              disabled={seleccionats.length === 0 || repetits.size > 0}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-sm font-semibold"
            >
              Importar {seleccionats.length} pressupostos
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
