"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2, X } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { LiniaPressupost, Projecte } from "@/lib/types";
import { sortPartides } from "@/lib/sort";
import { parseImport } from "@/lib/pressupost_linies";

interface Fila extends Omit<LiniaPressupost, "pressupost" | "import_altres"> {
  pressupost: string;
  import_altres: string;
}

const toFila = (l: LiniaPressupost): Fila => ({
  ...l,
  pressupost: l.pressupost ? String(l.pressupost) : "",
  import_altres: l.import_altres ? String(l.import_altres) : "",
});

export default function PressupostEditorModal({ projecte, onClose }: { projecte: Projecte; onClose: () => void }) {
  const { partides, setPressupostos } = useJustificacions();
  const [files, setFiles] = useState<Fila[]>(() => (projecte.pressupost_linies || []).map(toFila));
  const [error, setError] = useState<string | null>(null);
  const partidesOrdenades = sortPartides(partides.filter(p => p.activa !== false || files.some(f => f.partides.includes(p.id))));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = (i: number, patch: Partial<Fila>) => setFiles(fs => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, d: number) =>
    setFiles(fs => {
      const j = i + d;
      if (j < 0 || j >= fs.length) return fs;
      const next = [...fs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const addLinia = () =>
    setFiles(fs => [...fs, { id: `l${Date.now()}`, nom: "", grup: fs[fs.length - 1]?.grup, pressupost: "", partides: [], import_altres: "" }]);

  const handleSave = () => {
    const linies: LiniaPressupost[] = [];
    for (const [i, f] of files.entries()) {
      if (!f.nom.trim()) continue;
      const pressupost = parseImport(f.pressupost);
      const altres = parseImport(f.import_altres);
      if (Number.isNaN(pressupost) || Number.isNaN(altres)) {
        setError(`La línia ${i + 1} («${f.nom.trim()}») té un import que no és un número.`);
        return;
      }
      linies.push({ ...f, pressupost, import_altres: altres || undefined });
    }
    const saved = setPressupostos([{ projecte_id: projecte.id, linies }], "Edició manual");
    if (saved === 0) {
      setError("No s'ha desat: l'aplicació és en mode només de consulta o hi ha un altre canvi pendent. Torna-ho a provar.");
      return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-labelledby="pressupost-editor-title">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-6xl max-h-[90vh] flex flex-col">
        <div className="flex items-start justify-between p-6 border-b border-slate-100">
          <div>
            <h3 id="pressupost-editor-title" className="text-lg font-bold text-slate-900">Pressupost compromès — {projecte.codi}</h3>
            <p className="text-xs text-slate-500 mt-1">
              Una línia per categoria del pressupost del finançador. Tria les partides que hi compten: el que s&apos;hi imputa a la web es suma sol.
              Per al que es justifica fora (per exemple, personal del llibre de RRHH), escriu-ne l&apos;import a «Fora de la web».
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-600 rounded-lg" aria-label="Tancar">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-3">
          {files.length === 0 && <p className="text-sm text-slate-400">Encara no hi ha cap línia. Afegeix-ne o importa-les de l&apos;Excel de treball.</p>}
          {files.map((f, i) => (
            <div key={f.id} className="grid grid-cols-12 gap-2 items-start border border-slate-200 rounded-xl p-3">
              <div className="col-span-12 md:col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase">Grup</label>
                <input value={f.grup || ""} onChange={e => update(i, { grup: e.target.value })} placeholder="Despeses directes" className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs" />
              </div>
              <div className="col-span-12 md:col-span-3">
                <label className="block text-[10px] font-bold text-slate-400 uppercase">Categoria</label>
                <input value={f.nom} onChange={e => update(i, { nom: e.target.value })} placeholder="Lloguers d'espais" className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold" />
              </div>
              <div className="col-span-6 md:col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase">Pressupost (€)</label>
                <input value={f.pressupost} onChange={e => update(i, { pressupost: e.target.value })} inputMode="decimal" className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs text-right" />
              </div>
              <div className="col-span-6 md:col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase">Fora de la web (€)</label>
                <input value={f.import_altres} onChange={e => update(i, { import_altres: e.target.value })} inputMode="decimal" placeholder={f.altres_fonts ? "RRHH, altres…" : ""} className="w-full px-2 py-1.5 rounded-lg border border-slate-300 text-xs text-right" />
              </div>
              <div className="col-span-10 md:col-span-2">
                <label className="block text-[10px] font-bold text-slate-400 uppercase">Partides</label>
                <details className="relative">
                  <summary className="cursor-pointer px-2 py-1.5 rounded-lg border border-slate-300 text-xs truncate list-none">
                    {f.partides.length === 0 ? <span className="text-slate-400">Cap partida</span> : `${f.partides.length} partides`}
                  </summary>
                  <div className="absolute z-10 mt-1 w-72 max-h-64 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg p-2 space-y-0.5">
                    {partidesOrdenades.map(p => (
                      <label key={p.id} className="flex items-center space-x-2 text-xs px-1 py-0.5 rounded hover:bg-slate-50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={f.partides.includes(p.id)}
                          onChange={e => update(i, { partides: e.target.checked ? [...f.partides, p.id] : f.partides.filter(x => x !== p.id) })}
                          className="rounded border-slate-300 text-emerald-600"
                        />
                        <span>{p.codi}</span>
                      </label>
                    ))}
                  </div>
                </details>
                {f.partides.length > 0 && <p className="text-[10px] text-slate-500 mt-1 leading-tight">{f.partides.join(", ")}</p>}
              </div>
              <div className="col-span-2 md:col-span-1 flex md:flex-col items-center justify-end gap-1 pt-4">
                <button onClick={() => move(i, -1)} disabled={i === 0} className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Pujar línia"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button onClick={() => move(i, 1)} disabled={i === files.length - 1} className="p-1 rounded text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Baixar línia"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))} className="p-1 rounded text-slate-400 hover:text-rose-600" aria-label="Eliminar línia"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
          ))}
          <button onClick={addLinia} className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-dashed border-slate-300 hover:border-emerald-400 text-xs font-semibold text-slate-600">
            <Plus className="w-3.5 h-3.5" />
            <span>Afegir línia</span>
          </button>
          {error && <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>}
        </div>

        <div className="flex justify-end gap-2 p-4 border-t border-slate-100">
          <button onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50">Cancel·lar</button>
          <button onClick={handleSave} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">Desar pressupost</button>
        </div>
      </div>
    </div>
  );
}
