"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCheck, CheckCircle2, GitCompareArrows, Lock, Search } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { CAMP_DESAPAREGUDA, CAMPS_A3, labelCampA3 } from "@/lib/canvis_a3";
import { importActualitzat } from "@/lib/presentada";
import CanvisA3Llista from "@/components/CanvisA3Llista";
import ImputacioModal from "@/components/ImputacioModal";
import { Despesa, Imputacio } from "@/lib/types";

const PAGE_SIZE = 50;
const SENSE_DETALL = "_sense_detall";
const fmt = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function CanvisPage() {
  const { despeses, imputacions, projectes, activeExercici, marcarCanvisRevisats } = useJustificacions();
  const [cerca, setCerca] = useState("");
  const [camp, setCamp] = useState("tots");
  const [nomesImputades, setNomesImputades] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [seleccio, setSeleccio] = useState<Set<string>>(new Set());
  const [oberta, setOberta] = useState<Despesa | null>(null);
  const [missatge, setMissatge] = useState<{ ok: boolean; text: string } | null>(null);

  const impsDe = useMemo(() => {
    const map = new Map<string, Imputacio[]>();
    for (const i of imputacions) {
      const list = map.get(i.despesa_id);
      if (list) list.push(i);
      else map.set(i.despesa_id, [i]);
    }
    return map;
  }, [imputacions]);
  const projecteDe = useMemo(() => new Map(projectes.map(p => [p.id, p])), [projectes]);

  const pendents = useMemo(() => despeses.filter(d => d.modificat_a3), [despeses]);
  const perCamp = useMemo(() => {
    const n = new Map<string, number>();
    for (const d of pendents) {
      const camps = d.canvis_a3?.length ? d.canvis_a3.map(c => c.camp) : [SENSE_DETALL];
      camps.forEach(c => n.set(c, (n.get(c) || 0) + 1));
    }
    return n;
  }, [pendents]);
  const ordreCamps = [...CAMPS_A3.map(c => c.camp as string), CAMP_DESAPAREGUDA, SENSE_DETALL].filter(c => perCamp.has(c));
  // The last change of the chosen kind was reviewed: back to all of them
  const campActiu = camp !== "tots" && !perCamp.has(camp) ? "tots" : camp;

  const filtrades = useMemo(() => {
    const terme = cerca.trim().toLowerCase();
    return pendents
      .filter(d => {
        if (campActiu === SENSE_DETALL && d.canvis_a3?.length) return false;
        if (campActiu !== SENSE_DETALL && campActiu !== "tots" && !d.canvis_a3?.some(c => c.camp === campActiu)) return false;
        if (nomesImputades && !impsDe.has(d.id)) return false;
        return !terme || [d.ndoc_a3, d.factura, d.proveidor, d.partida_id, d.pis].some(t => (t || "").toLowerCase().includes(terme));
      })
      .sort((a, b) => a.ndoc_a3.localeCompare(b.ndoc_a3, "ca", { numeric: true }));
  }, [pendents, cerca, campActiu, nomesImputades, impsDe]);

  // Only what is on the list now can be marked
  const marcades = filtrades.filter(d => seleccio.has(d.id)).map(d => d.id);
  const totes = filtrades.length > 0 && marcades.length === filtrades.length;

  const revisar = (ids: string[]) => {
    const n = marcarCanvisRevisats(ids);
    if (n === 0) {
      setMissatge({ ok: false, text: "No s'ha desat cap canvi. Torna-ho a provar." });
      return;
    }
    setMissatge({ ok: true, text: `${n === 1 ? "1 factura marcada com a revisada" : `${n} factures marcades com a revisades`}. Queda registrat a l'historial.` });
    setSeleccio(prev => new Set([...prev].filter(id => !ids.includes(id))));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-slate-900 flex items-center space-x-2">
          <GitCompareArrows className="w-6 h-6 text-emerald-600" />
          <span>Canvis de l&apos;A3 pendents de revisar</span>
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Exercici <strong className="text-slate-800">{activeExercici}</strong> &mdash; Factures que l&apos;A3 ha canviat des de la darrera revisió. Es queden aquí fins que algú les marca com a revisades.
        </p>
      </div>

      {missatge && (
        <div
          role={missatge.ok ? "status" : "alert"}
          className={`p-3 rounded-xl border text-sm ${missatge.ok ? "bg-emerald-50 border-emerald-200 text-emerald-800" : "bg-rose-50 border-rose-200 text-rose-800"}`}
        >
          {missatge.text}
        </div>
      )}

      {pendents.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-2" />
          <p className="font-semibold text-slate-800">No hi ha canvis pendents de revisar</p>
        </div>
      ) : (
        <>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center gap-3 text-sm">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={cerca}
                onChange={e => { setCerca(e.target.value); setLimit(PAGE_SIZE); }}
                placeholder="Document, factura, proveïdor, partida, pis..."
                aria-label="Cercar als canvis pendents"
                className="w-72 max-w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <select
              value={campActiu}
              onChange={e => { setCamp(e.target.value); setLimit(PAGE_SIZE); }}
              aria-label="Què ha canviat"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="tots">Qualsevol canvi ({pendents.length})</option>
              {ordreCamps.map(c => (
                <option key={c} value={c}>{c === SENSE_DETALL ? "Sense valor anterior (versió antiga)" : labelCampA3(c)} ({perCamp.get(c)})</option>
              ))}
            </select>
            <label className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={nomesImputades} onChange={e => setNomesImputades(e.target.checked)} />
              <span>Només les que tenen imputacions</span>
            </label>
            <div className="ml-auto flex items-center gap-3" data-edicio>
              <span className="text-xs text-slate-500">{marcades.length} {marcades.length === 1 ? "seleccionada" : "seleccionades"}</span>
              <button
                onClick={() => revisar(marcades)}
                disabled={marcades.length === 0}
                className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Marcar com a revisades</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
                  <th className="py-3 px-3 w-10" data-edicio>
                    <input
                      type="checkbox"
                      checked={totes}
                      onChange={() => setSeleccio(totes ? new Set() : new Set(filtrades.map(d => d.id)))}
                      aria-label={`Seleccionar les ${filtrades.length} factures de la llista`}
                      title={`Seleccionar les ${filtrades.length} factures de la llista`}
                    />
                  </th>
                  <th className="py-3 px-3">Doc A3 / Factura</th>
                  <th className="py-3 px-3">Proveïdor</th>
                  <th className="py-3 px-3">Què ha canviat (abans → ara)</th>
                  <th className="py-3 px-3">Imputada a</th>
                  <th className="py-3 px-3 text-right" data-edicio>Acció</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtrades.slice(0, limit).map(d => (
                  <tr key={d.id} className="align-top">
                    <td className="py-3 px-3" data-edicio>
                      <input
                        type="checkbox"
                        checked={seleccio.has(d.id)}
                        onChange={() => setSeleccio(prev => {
                          const next = new Set(prev);
                          if (!next.delete(d.id)) next.add(d.id);
                          return next;
                        })}
                        aria-label={`Seleccionar ${d.ndoc_a3}`}
                      />
                    </td>
                    <td className="py-3 px-3">
                      <span className="font-bold text-slate-900">{d.ndoc_a3}</span>
                      <span className="block text-xs text-slate-500">{d.factura || "Sense Fra."}</span>
                    </td>
                    <td className="py-3 px-3 max-w-xs">
                      <span className="text-slate-800">{d.proveidor}</span>
                      <span className="block text-xs text-slate-500">{d.partida_id}</span>
                    </td>
                    <td className="py-3 px-3"><CanvisA3Llista canvis={d.canvis_a3} actual={d} /></td>
                    <td className="py-3 px-3 text-xs space-y-1">
                      {(impsDe.get(d.id) || []).map(i => {
                        const p = projecteDe.get(i.projecte_id);
                        const nou = importActualitzat(i, d);
                        return (
                          <div key={i.id}>
                            <span className="font-semibold text-slate-800">{p?.codi || i.projecte_id}</span> {fmt(i.import)} €
                            {p?.justificacio_presentada && (
                              <span className="ml-1 inline-flex items-center px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 text-[10px] font-bold">
                                <Lock className="w-3 h-3 mr-0.5" aria-hidden="true" />Presentada
                              </span>
                            )}
                            {nou !== null && <span className="block text-rose-700 font-semibold">Amb el cost actual serien {fmt(nou)} €</span>}
                          </div>
                        );
                      })}
                      {!impsDe.has(d.id) && <span className="text-slate-500">Sense imputar</span>}
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap" data-edicio>
                      <button onClick={() => revisar([d.id])} className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                        Revisada
                      </button>
                      <button onClick={() => setOberta(d)} className="block ml-auto mt-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800 hover:underline">
                        Obrir imputació
                      </button>
                    </td>
                  </tr>
                ))}
                {filtrades.length === 0 && (
                  <tr><td colSpan={6} className="py-10 text-center text-slate-500">Cap canvi pendent amb aquest filtre.</td></tr>
                )}
              </tbody>
            </table>
            {filtrades.length > limit && (
              <div className="p-3 text-center border-t border-slate-100 text-xs">
                <span className="text-slate-500">Mostrant {limit} de {filtrades.length}</span>
                <button onClick={() => setLimit(l => l + PAGE_SIZE)} className="ml-2 font-semibold text-emerald-700 hover:underline">Mostrar-ne més</button>
              </div>
            )}
          </div>
          <p className="text-xs text-slate-500">
            Qui ha revisat cada canvi consta a l&apos;<Link href="/historial" className="font-semibold text-emerald-700 hover:underline">Historial de Canvis</Link>.
          </p>
        </>
      )}
      {oberta && <ImputacioModal despesa={oberta} onClose={() => setOberta(null)} />}
    </div>
  );
}
