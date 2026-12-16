"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Check, ClipboardList, Download, FileSpreadsheet, Link2, Loader2, Lock, LockOpen, Pencil } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { buildInformeProjecte, exerciciInforme, foraPeriodePerProjecte, InformeFila } from "@/lib/informes";
import { exportInformeProjecteExcel } from "@/lib/informe_exporter";
import { formatDateCa, formatPeriode, parsePeriode } from "@/lib/periode";
import { Execucio } from "@/lib/pressupost";
import { compareText } from "@/lib/sort";
import { comparativaPressupost } from "@/lib/pressupost_linies";
import PressupostEditorModal from "@/components/PressupostEditorModal";
import ImportPressupostosModal from "@/components/ImportPressupostosModal";

const fmtEur = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtPct = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const ESTAT_STYLE: Record<Execucio["estat"], { label: string; bar: string; badge: string }> = {
  sense: { label: "Sense pressupost definit", bar: "bg-slate-300", badge: "bg-slate-100 text-slate-600" },
  ok: { label: "En curs", bar: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-800" },
  alerta: { label: "Prop del límit", bar: "bg-amber-500", badge: "bg-amber-100 text-amber-800" },
  excedit: { label: "Pressupost superat", bar: "bg-rose-500", badge: "bg-rose-100 text-rose-800" },
};

function InformesContent() {
  const {
    despeses, imputacions, projectes, partides, activeExercici, setActiveExercici, isLoading,
    altresExercicis, demanarAltresExercicis, setJustificacioPresentada, revisarForaPeriode,
  } = useJustificacions();
  const router = useRouter();
  const searchParams = useSearchParams();
  const projecteParam = searchParams.get("projecte");
  const alertesPeriode = searchParams.get("alertes") === "periode";

  const [selectedId, setSelectedId] = useState<string>("");
  const [nomesForaPeriode, setNomesForaPeriode] = useState(false);
  const [editingPressupost, setEditingPressupost] = useState(false);
  const [importingPressupostos, setImportingPressupostos] = useState(false);

  // Invoices of the exercicis next to this one: they may belong to a project of this report
  useEffect(() => {
    demanarAltresExercicis(true);
    return () => demanarAltresExercicis(false);
  }, []);
  const altres = useMemo(() => (Array.isArray(altresExercicis) ? altresExercicis : []), [altresExercicis]);

  // Projects with imputations (any state) plus the active ones; the rest have nothing to report
  const imputedIds = useMemo(() => new Set([...imputacions, ...altres.flatMap(a => a.imputacions)].map(i => i.projecte_id)), [imputacions, altres]);
  const options = useMemo(
    () => projectes.filter(p => p.actiu || imputedIds.has(p.id)).sort((a, b) => compareText(a.codi, b.codi) || compareText(a.financador, b.financador)),
    [projectes, imputedIds]
  );

  // Same invoices as the report of each project: those of another exercici count if they go in this one
  const alerts = useMemo(() => {
    const periodes = new Map(projectes.map(p => [p.id, parsePeriode(p.dates_text)]));
    const daltres = altres.flatMap(a =>
      a.imputacions.filter(i => exerciciInforme(periodes.get(i.projecte_id) ?? null, a.exercici) === activeExercici)
    );
    return foraPeriodePerProjecte(projectes, [...despeses, ...altres.flatMap(a => a.despeses)], [...imputacions, ...daltres]);
  }, [projectes, despeses, imputacions, altres, activeExercici]);

  // Initial selection: ?projecte=, else the first project with period alerts (?alertes=periode), else the first with imputations
  useEffect(() => {
    if (selectedId && options.some(p => p.id === selectedId)) return;
    const fromParam = projecteParam ? options.find(p => p.id === projecteParam || p.codi === projecteParam) : undefined;
    const fromAlert = alertesPeriode ? alerts[0]?.projecte : undefined;
    const withImputacions = options.find(p => imputedIds.has(p.id));
    const initial = fromParam || fromAlert || withImputacions || options[0];
    setSelectedId(initial ? initial.id : "");
  }, [options, selectedId, projecteParam, alertesPeriode, alerts, imputedIds]);

  const projecte = options.find(p => p.id === selectedId) || null;
  const informe = useMemo(
    () => (projecte ? buildInformeProjecte(projecte, despeses, imputacions, partides, activeExercici, altres) : null),
    [projecte, despeses, imputacions, partides, activeExercici, altres]
  );

  const comparativa = useMemo(() => {
    if (!informe || !informe.projecte.pressupost_linies?.length) return null;
    return comparativaPressupost(informe.projecte.pressupost_linies, new Map(informe.perPartida.map(p => [p.partida_id, p.total])));
  }, [informe]);

  const files = informe ? (nomesForaPeriode ? informe.files.filter(f => f.foraPeriode) : informe.files) : [];

  const presentada = projecte?.justificacio_presentada;
  const pendentsPeriode = informe ? informe.files.filter(f => f.foraPeriode && !f.foraPeriodeRevisat) : [];
  const importsDiferents = informe ? informe.files.filter(f => f.importActualitzat !== null) : [];
  // Exercici whose report has the invoices of this one (a 2026 project looked at from 2027)
  const exerciciDelInforme = informe ? exerciciInforme(informe.periode, activeExercici) : activeExercici;

  const revisar = (quines: InformeFila[], revisat: boolean) => {
    if (projecte) revisarForaPeriode(quines.map(f => ({ imputacio_id: f.imputacio_id, exercici: f.exercici })), projecte.id, revisat);
  };

  const handlePresentada = () => {
    if (!projecte || !informe) return;
    const text = presentada
      ? `Vols desmarcar la justificació de ${projecte.codi} com a presentada?\n\nEls seus imports es podran tornar a modificar.`
      : `Vols marcar la justificació de ${projecte.codi} com a presentada?\n\nEs bloquejaran els ${informe.files.length} imports imputats (${fmtEur(informe.total)} €): no els podrà canviar ningú ni una nova càrrega de l'A3 fins que es desmarqui.`;
    if (confirm(text)) setJustificacioPresentada(projecte.id, !presentada);
  };

  // Linking an invoice of another exercici is imputing it to this project in its own exercici
  const anarAExercici = (exercici: number) => {
    setActiveExercici(exercici);
    router.push("/despeses?filter=pendent");
  };

  const handleDownload = () => {
    if (!informe) return;
    const buffer = exportInformeProjecteExcel(informe, activeExercici);
    const blob = new Blob([buffer as any], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Informe_${informe.projecte.codi}_${activeExercici}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  if (isLoading) {
    return (
      <div className="flex items-center space-x-2 text-sm text-slate-500" aria-busy="true">
        <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
        <span>Carregant dades de l&apos;exercici...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900 flex items-center space-x-2">
            <ClipboardList className="w-6 h-6 text-emerald-600" />
            <span>Informes de Justificació</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Exercici <strong className="text-slate-800">{activeExercici}</strong> &mdash; Factures imputades a cada projecte, amb el control del pressupost i del període.
          </p>
        </div>
        <button
          onClick={handleDownload}
          disabled={!informe || informe.files.length === 0 || altresExercicis === null}
          title={altresExercicis === null ? "Carregant les factures d'altres exercicis…" : undefined}
          className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium text-sm shadow-sm transition-all"
        >
          <Download className="w-4 h-4" />
          <span>Descarregar informe Excel</span>
        </button>
      </div>

      {/* Period alerts of all projects */}
      {alerts.length > 0 && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2" role="alert">
          <div className="flex items-center space-x-2 text-sm font-semibold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>Imputacions de factures fora del període de justificació del projecte</span>
          </div>
          <ul className="flex flex-wrap gap-2">
            {alerts.map(a => (
              <li key={a.projecte.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedId(a.projecte.id);
                    setNomesForaPeriode(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-xs font-semibold text-amber-900 transition-colors"
                >
                  {a.projecte.codi}: {a.count} {a.count === 1 ? "factura" : "factures"} ({fmtEur(a.total)} €)
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Project selector */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 flex flex-col sm:flex-row sm:items-center gap-3">
        <label htmlFor="informe-projecte" className="text-xs font-bold text-slate-500 uppercase tracking-wider">
          Projecte
        </label>
        <select
          id="informe-projecte"
          value={selectedId}
          onChange={e => {
            setSelectedId(e.target.value);
            setNomesForaPeriode(false);
          }}
          className="flex-1 max-w-xl px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
        >
          {options.length === 0 && <option value="">No hi ha projectes</option>}
          {options.map(p => (
            <option key={p.id} value={p.id}>
              {p.codi}
              {p.financador ? ` — ${p.financador}` : ""}
              {p.actiu ? "" : " (tancat)"}
            </option>
          ))}
        </select>
        {projecte && (
          <span className="text-xs text-slate-500">
            Període: <strong className="text-slate-700">{formatPeriode(informe?.periode ?? null)}</strong>
          </span>
        )}
        {projecte && (
          <button
            data-edicio
            onClick={handlePresentada}
            className={`sm:ml-auto inline-flex items-center space-x-1.5 px-3 py-2 rounded-xl text-xs font-semibold border ${
              presentada ? "border-slate-300 text-slate-700 hover:bg-slate-50" : "border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100"
            }`}
          >
            {presentada ? <LockOpen className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>{presentada ? "Desmarcar com a presentada" : "Marcar com a presentada"}</span>
          </button>
        )}
      </div>

      {presentada && (
        <div role="status" className="p-4 rounded-2xl bg-sky-50 border border-sky-200 text-sm text-sky-900 flex items-start space-x-2">
          <Lock className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>
            <strong>Justificació presentada</strong> (marcada el {formatDateCa(presentada.data.slice(0, 10))}{presentada.usuari ? ` per ${presentada.usuari}` : ""}). Els imports imputats estan bloquejats.
          </span>
        </div>
      )}

      {importsDiferents.length > 0 && (
        <div role="alert" className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-900 space-y-1">
          <p className="font-semibold flex items-center space-x-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{importsDiferents.length === 1 ? "1 factura té" : `${importsDiferents.length} factures tenen`} ara un cost que no correspon a l&apos;import imputat</span>
          </p>
          <ul className="text-xs list-disc pl-10">
            {importsDiferents.slice(0, 10).map(f => (
              <li key={f.imputacio_id}>{f.despesa.ndoc_a3}: imputat {fmtEur(f.import)} €; amb el cost actual serien {fmtEur(f.importActualitzat!)} €</li>
            ))}
            {importsDiferents.length > 10 && <li>i {importsDiferents.length - 10} més</li>}
          </ul>
        </div>
      )}

      {altresExercicis === "error" && (
        <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          No s&apos;han pogut llegir les factures d&apos;altres exercicis: si el projecte en té, no surten en aquest informe.
        </div>
      )}

      {informe && exerciciDelInforme !== activeExercici && informe.files.length > 0 && (
        <div role="status" className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 text-sm">
          El període d&apos;aquest projecte no inclou el {activeExercici}: aquestes factures també surten a l&apos;informe de l&apos;exercici {exerciciDelInforme}.{" "}
          <button onClick={() => setActiveExercici(exerciciDelInforme)} className="font-semibold text-emerald-700 hover:underline">Veure&apos;l</button>
        </div>
      )}

      {informe && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total imputat</span>
              <p className="text-2xl font-black text-emerald-600">{fmtEur(informe.total)} €</p>
              <p className="text-xs text-slate-500">{informe.files.length} {informe.files.length === 1 ? "factura" : "factures"}</p>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Pressupost</span>
              {informe.execucio.estat === "sense" ? (
                <>
                  <p className="text-2xl font-black text-slate-300">&mdash;</p>
                  <p className="text-xs text-slate-500">
                    Defineix-lo a <Link href="/projectes" className="font-semibold text-emerald-700 hover:underline">Projectes</Link>
                    {comparativa && <span className="block">Compromès amb el finançador: {fmtEur(comparativa.pressupost)} €</span>}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-2xl font-black text-slate-900">{fmtEur(informe.execucio.pressupost)} €</p>
                  <p className={`text-xs font-semibold ${informe.execucio.disponible < 0 ? "text-rose-600" : "text-slate-500"}`}>
                    {informe.execucio.disponible < 0 ? "Superat per" : "Disponible"} {fmtEur(Math.abs(informe.execucio.disponible))} €
                  </p>
                </>
              )}
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-2">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Execució</span>
              <div className="flex items-center justify-between">
                <p className="text-2xl font-black text-slate-900">
                  {informe.execucio.estat === "sense" ? "—" : `${fmtPct(informe.execucio.pct)}%`}
                </p>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${ESTAT_STYLE[informe.execucio.estat].badge}`}>
                  {ESTAT_STYLE[informe.execucio.estat].label}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label="Execució del pressupost" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.max(0, Math.min(100, informe.execucio.pct))}>
                <div
                  className={`h-full rounded-full ${ESTAT_STYLE[informe.execucio.estat].bar}`}
                  style={{ width: `${Math.max(0, Math.min(100, informe.execucio.pct))}%` }}
                />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Fora de període</span>
              <p className={`text-2xl font-black ${informe.foraPeriode.pendents > 0 ? "text-amber-600" : "text-emerald-600"}`}>
                {informe.foraPeriode.count}
              </p>
              {informe.foraPeriode.count > 0 && (
                <p className="text-xs font-semibold text-slate-700">
                  {informe.foraPeriode.pendents > 0 ? `${informe.foraPeriode.pendents} per revisar` : "Totes revisades"}
                </p>
              )}
              <p className="text-xs text-slate-500">
                {informe.periode
                  ? informe.foraPeriode.count > 0
                    ? `${fmtEur(informe.foraPeriode.total)} € imputats a factures fora del període`
                    : "Totes les factures són dins del període"
                  : "El projecte no té un període vàlid (dd/mm/aaaa-dd/mm/aaaa)"}
              </p>
            </div>
          </div>

          {/* Budget committed with the funder, by category */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">Pressupost compromès amb el finançador</h2>
                <p className="text-xs text-slate-500">Per categoria del pressupost: compromès, imputat a la web, justificat fora i desviació.</p>
              </div>
              <div className="flex gap-2">
                <button data-edicio onClick={() => setImportingPressupostos(true)} className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700">
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Importar de l&apos;Excel</span>
                </button>
                <button data-edicio onClick={() => setEditingPressupost(true)} className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold">
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{comparativa ? "Editar" : "Definir"}</span>
                </button>
              </div>
            </div>
            {!comparativa ? (
              <p className="text-sm text-slate-400">
                Aquest projecte encara no té el pressupost per categories. Defineix-lo o importa&apos;l de les pestanyes de projecte de l&apos;Excel de treball.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-400 font-semibold text-xs uppercase tracking-wider">
                      <th className="pb-2 pr-3">Categoria</th>
                      <th className="pb-2 pr-3 text-right">Compromès</th>
                      <th className="pb-2 pr-3 text-right">Imputat a la web</th>
                      <th className="pb-2 pr-3 text-right">Fora de la web</th>
                      <th className="pb-2 pr-3 text-right">Total justificat</th>
                      <th className="pb-2 pr-3 text-right">Desviació</th>
                      <th className="pb-2 text-right">% exec.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {comparativa.files.map((f, i) => {
                      const nouGrup = f.linia.grup && f.linia.grup !== comparativa.files[i - 1]?.linia.grup;
                      const pctClass = f.pct === null ? "text-slate-400" : f.pct > 100 ? "text-rose-600" : f.pct >= 90 ? "text-amber-600" : "text-slate-700";
                      return (
                        <React.Fragment key={f.linia.id}>
                          {nouGrup && (
                            <tr className="bg-slate-50">
                              <td colSpan={7} className="py-1.5 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">{f.linia.grup}</td>
                            </tr>
                          )}
                          <tr>
                            <td className="py-2 pr-3">
                              <span className="font-semibold text-slate-800">{f.linia.nom}</span>
                              <span className="block text-[10px] text-slate-500">
                                {f.linia.partides.length > 0 ? f.linia.partides.join(", ") : f.linia.altres_fonts ? "Fora de la web (RRHH o altres)" : "Sense partides assignades"}
                              </span>
                              {f.partidesRepetides.length > 0 && (
                                <span className="block text-[10px] font-semibold text-amber-700">Ja comptades en una línia anterior: {f.partidesRepetides.join(", ")}</span>
                              )}
                            </td>
                            <td className="py-2 pr-3 text-right whitespace-nowrap text-slate-700">{fmtEur(f.linia.pressupost)} €</td>
                            <td className="py-2 pr-3 text-right whitespace-nowrap text-slate-700">{fmtEur(f.imputat)} €</td>
                            <td className="py-2 pr-3 text-right whitespace-nowrap text-slate-500">{f.altres ? `${fmtEur(f.altres)} €` : "—"}</td>
                            <td className="py-2 pr-3 text-right whitespace-nowrap font-bold text-slate-900">{fmtEur(f.total)} €</td>
                            <td className={`py-2 pr-3 text-right whitespace-nowrap font-semibold ${f.desviacio > 0 ? "text-rose-600" : "text-slate-600"}`}>{fmtEur(f.desviacio)} €</td>
                            <td className={`py-2 text-right whitespace-nowrap font-semibold ${pctClass}`}>{f.pct === null ? "—" : `${fmtPct(f.pct)}%`}</td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 font-black text-slate-900 whitespace-nowrap">
                      <td className="pt-2">Total</td>
                      <td className="pt-2 text-right">{fmtEur(comparativa.pressupost)} €</td>
                      <td className="pt-2 text-right">{fmtEur(comparativa.imputat)} €</td>
                      <td className="pt-2 text-right">{fmtEur(comparativa.altres)} €</td>
                      <td className="pt-2 text-right">{fmtEur(comparativa.total)} €</td>
                      <td className={`pt-2 text-right ${comparativa.desviacio > 0 ? "text-rose-600" : ""}`}>{fmtEur(comparativa.desviacio)} €</td>
                      <td className="pt-2 text-right">{comparativa.pressupost ? `${fmtPct((comparativa.total / comparativa.pressupost) * 100)}%` : "—"}</td>
                    </tr>
                  </tfoot>
                </table>
                {comparativa.senseLinia.length > 0 && (
                  <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <span className="font-semibold">Imputat en partides que no són a cap categoria del pressupost:</span>{" "}
                    {comparativa.senseLinia.map(s => `${s.partida_id} (${fmtEur(s.imputat)} €)`).join("; ")}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Per partida */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3">
            <h2 className="text-base font-bold text-slate-900">Imputat per partida</h2>
            {informe.perPartida.length === 0 ? (
              <p className="text-sm text-slate-400">Aquest projecte encara no té cap factura imputada a l&apos;exercici {activeExercici}.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-slate-400 font-semibold text-xs uppercase tracking-wider">
                      <th className="pb-2">Partida</th>
                      <th className="pb-2 text-center">Factures</th>
                      <th className="pb-2 text-right">Total imputat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {informe.perPartida.map(p => (
                      <tr key={p.partida_id}>
                        <td className="py-2">
                          <span className="font-semibold text-slate-800">{p.partida_id}</span>
                          {p.partida_nom !== p.partida_id && <span className="text-xs text-slate-500 ml-2">{p.partida_nom}</span>}
                        </td>
                        <td className="py-2 text-center text-slate-600">{p.count}</td>
                        <td className="py-2 text-right font-bold text-slate-900">{fmtEur(p.total)} €</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 font-black text-slate-900">
                      <td className="pt-2">Total</td>
                      <td className="pt-2 text-center">{informe.files.length}</td>
                      <td className="pt-2 text-right">{fmtEur(informe.total)} €</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Detail */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">Factures imputades</h2>
                {informe.altresExercicis.count > 0 && (
                  <p className="text-xs text-slate-500">
                    Inclou {informe.altresExercicis.count} {informe.altresExercicis.count === 1 ? "factura d'un altre exercici" : "factures d'altres exercicis"} ({fmtEur(informe.altresExercicis.total)} €).
                  </p>
                )}
              </div>
              {pendentsPeriode.length > 1 && (
                <button data-edicio onClick={() => revisar(pendentsPeriode, true)} className="ml-auto inline-flex items-center space-x-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900">
                  <Check className="w-3.5 h-3.5" />
                  <span>Marcar les {pendentsPeriode.length} fora de període com a revisades</span>
                </button>
              )}
              <label className="inline-flex items-center space-x-2 text-xs font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nomesForaPeriode}
                  onChange={e => setNomesForaPeriode(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>Només fora de període ({informe.foraPeriode.count})</span>
              </label>
            </div>
            <div className="overflow-x-auto max-h-[36rem] overflow-y-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="sticky top-0 bg-white">
                  <tr className="border-b border-slate-100 text-slate-400 font-semibold text-xs uppercase tracking-wider">
                    <th className="pb-2 pr-3">Data</th>
                    <th className="pb-2 pr-3">Doc / Factura</th>
                    <th className="pb-2 pr-3">Proveïdor</th>
                    <th className="pb-2 pr-3">Partida</th>
                    <th className="pb-2 pr-3 text-right">Total factura</th>
                    <th className="pb-2 pr-3 text-right" title="Base + IVA de la part de la factura que va a aquesta partida">Cost partida</th>
                    <th className="pb-2 pr-3 text-right">%</th>
                    <th className="pb-2 text-right">Imputat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {files.map(f => (
                    <tr key={`${f.exercici}_${f.imputacio_id}`} className={f.foraPeriode && !f.foraPeriodeRevisat ? "bg-amber-50/70" : ""}>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {formatDateCa(f.despesa.data_emissio)}
                        {f.foraPeriode && (
                          <span className="ml-2 inline-flex items-center gap-1.5 align-middle">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${f.foraPeriodeRevisat ? "bg-slate-200 text-slate-700" : "bg-amber-200 text-amber-900"}`}
                              title="Data fora del període de justificació del projecte"
                            >
                              Fora de període{f.foraPeriodeRevisat ? " · revisat" : ""}
                            </span>
                            <button
                              data-edicio
                              onClick={() => revisar([f], !f.foraPeriodeRevisat)}
                              className="text-[11px] font-semibold text-emerald-700 hover:underline"
                              aria-label={`${f.foraPeriodeRevisat ? "Desfer la revisió de" : "Marcar com a revisada"} ${f.despesa.ndoc_a3}`}
                            >
                              {f.foraPeriodeRevisat ? "Desfer" : "Marcar revisat"}
                            </button>
                          </span>
                        )}
                        {f.exercici !== activeExercici && (
                          <span className="block w-fit mt-1 px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 text-[10px] font-bold">Exercici {f.exercici}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="font-semibold text-slate-800">{f.despesa.ndoc_a3}</span>
                        <span className="block text-xs text-slate-500">{f.despesa.factura}</span>
                      </td>
                      <td className="py-2 pr-3 text-slate-700">{f.despesa.proveidor}</td>
                      <td className="py-2 pr-3 text-slate-600">{f.partida_id}</td>
                      <td className="py-2 pr-3 text-right text-slate-600 whitespace-nowrap">
                        {fmtEur(f.total_factura)} €
                        {f.repartida && <span className="block text-[10px] font-semibold text-violet-700" title="La factura està repartida en diverses línies; aquest és el total de tota la factura">Factura repartida</span>}
                      </td>
                      <td className="py-2 pr-3 text-right text-slate-600 whitespace-nowrap">{fmtEur(f.despesa.cost_total)} €</td>
                      <td className="py-2 pr-3 text-right text-slate-600">{fmtPct(f.percentatge)}%</td>
                      <td className="py-2 text-right font-bold text-slate-900">{fmtEur(f.import)} €</td>
                    </tr>
                  ))}
                  {files.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-6 text-center text-slate-400 text-sm">
                        {nomesForaPeriode ? "Cap factura fora de període." : "Cap factura imputada a aquest projecte."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div data-edicio className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex flex-wrap items-center gap-2">
              <Link2 className="w-4 h-4 text-slate-500" />
              <span>
                Per vincular una factura d&apos;un altre exercici (per exemple, l&apos;auditoria facturada l&apos;any següent), imputa-la a {informe.projecte.codi} des del seu exercici: sortirà en aquest informe.
              </span>
              {[activeExercici - 1, activeExercici + 1]
                .filter(y => exerciciInforme(informe.periode, y) === activeExercici && !presentada)
                .map(y => (
                  <button key={y} onClick={() => anarAExercici(y)} className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 font-semibold text-slate-700">
                    Anar a les factures del {y}
                  </button>
                ))}
            </div>
          </div>
        </>
      )}
      {editingPressupost && projecte && <PressupostEditorModal projecte={projecte} onClose={() => setEditingPressupost(false)} />}
      {importingPressupostos && <ImportPressupostosModal onClose={() => setImportingPressupostos(false)} />}
    </div>
  );
}

export default function InformesPage() {
  return (
    <Suspense fallback={null}>
      <InformesContent />
    </Suspense>
  );
}
