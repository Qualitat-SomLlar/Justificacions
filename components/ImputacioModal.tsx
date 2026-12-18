"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { X, Plus, Trash2, AlertTriangle, Lock, CheckCircle2, Info, Building2, Calendar, FileText, Percent, Euro } from "lucide-react";
import { Despesa, Projecte, Imputacio } from "@/lib/types";
import { useJustificacions } from "@/lib/store";
import { importImputable, percentCents } from "@/lib/sync_utils";
import { formatDateCa, formatPeriode, isOutsidePeriode, parsePeriode } from "@/lib/periode";
import { execucioOf, imputatPerProjecte } from "@/lib/pressupost";
import { sortProjectes } from "@/lib/sort";
import { foraPeriodeRevisat } from "@/lib/informes";
import { diesPeriode, extreurePeriodeFacturat, periodeFacturatRevisat, suggerimentPeriode } from "@/lib/periode_facturat";
import CanvisA3Llista from "./CanvisA3Llista";

interface ImputacioModalProps {
  despesa: Despesa;
  onClose: () => void;
}

interface AllocationRow {
  projecte_id: string;
  percentatge: number;
  import: number;
  observacions?: string;
  /** Project this row had when the modal opened (saved imputation), to warn if it is replaced */
  original_projecte_id?: string;
}

export default function ImputacioModal({ despesa, onClose }: ImputacioModalProps) {
  const { projectes, imputacions, saveImputacions, despeses } = useJustificacions();

  const [allocations, setAllocations] = useState<AllocationRow[]>([]);
  const [comentariGlobal, setComentariGlobal] = useState("");
  // Share of the invoice that can't be charged to any project (e.g. months outside the funded period)
  const [nsPct, setNsPct] = useState(0);
  const [nsMotiu, setNsMotiu] = useState("");
  // Rows where the billed-period suggestion was applied in this dialog (so it isn't applied twice)
  const [aplicats, setAplicats] = useState<Set<number>>(new Set());

  // Preload existing allocations once per despesa: later store updates (e.g. a Firestore
  // snapshot) must not overwrite what the user is typing
  const loadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (loadedFor.current === despesa.id) return;
    loadedFor.current = despesa.id;
    setNsPct(despesa.no_subvencionable?.percentatge || 0);
    setNsMotiu(despesa.no_subvencionable?.motiu || "");
    // Submitted projects first: at 100% the last line takes the cents and theirs can't change
    const presentat = (id: string) => Boolean(projectes.find(p => p.id === id)?.justificacio_presentada);
    const existing = imputacions
      .filter(imp => imp.despesa_id === despesa.id)
      .sort((a, b) => Number(presentat(b.projecte_id)) - Number(presentat(a.projecte_id)));
    if (existing.length > 0) {
      setAllocations(
        existing.map(e => ({
          projecte_id: e.projecte_id,
          percentatge: e.percentatge,
          import: e.import,
          observacions: e.observacions || "",
          original_projecte_id: e.projecte_id
        }))
      );
    } else {
      // Default: one row at 100% to the first active project
      const firstProj = projectes.find(p => p.actiu && !p.justificacio_presentada)?.id || "";
      setAllocations([
        {
          projecte_id: firstProj,
          percentatge: 100,
          import: importImputable(despesa),
          observacions: ""
        }
      ]);
    }
  }, [despesa, imputacions, projectes]);

  // Close with Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Credit notes (abonaments) have a negative total: percentages stay positive, amounts keep the sign
  // What is imputed is the cost total (base + IVA, IRPF included). Current value: a new A3 import
  // may have changed it while the modal was open
  const despesaActual = despeses.find(d => d.id === despesa.id) || despesa;
  const totalImputable = importImputable(despesaActual);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  // % derived from € keeps 4 decimals so that e.g. 1 € + 1 € + 1 € of 3 € adds up to 100%
  const round4 = (n: number) => Math.round(n * 10000) / 10000;
  const importFromPercent = (p: number) => round2((p / 100) * totalImputable);

  // At exactly 100% the last amount takes the remainder, as the store does when saving, so that
  // what is shown is what is saved (e.g. 50% + 50% of 10,01 € is 5,01 € + 5,00 €, not 10,02 €)
  const closeTo100 = (rows: AllocationRow[]): AllocationRow[] => {
    if (rows.length < 2) return rows;
    const pct = round2(rows.reduce((acc, r) => acc + r.percentatge, 0));
    if (percentCents(pct) !== 10000) return rows;
    const last = rows.length - 1;
    const others = rows.slice(0, last).reduce((acc, r) => acc + r.import, 0);
    return rows.map((r, i) => (i === last ? { ...r, import: round2(totalImputable - others) } : r));
  };

  const updateRow = (index: number, patch: Partial<AllocationRow>) => {
    setAllocations(prev => closeTo100(prev.map((row, i) => (i === index ? { ...row, ...patch } : row))));
  };

  const handlePercentChange = (index: number, val: number) => {
    const p = Math.max(0, Number.isFinite(val) ? val : 0);
    updateRow(index, { percentatge: p, import: importFromPercent(p) });
  };

  const handleImportChange = (index: number, val: number) => {
    const raw = Number.isFinite(val) ? val : 0;
    if (totalImputable === 0) {
      updateRow(index, { import: 0, percentatge: 0 });
      return;
    }
    // Amount entered as a positive number is taken with the sign of the invoice
    const imp = round2(Math.sign(totalImputable) * Math.abs(raw));
    updateRow(index, { import: imp, percentatge: round4((imp / totalImputable) * 100) });
  };

  const handleProjectChange = (index: number, projId: string) => {
    updateRow(index, { projecte_id: projId });
    setAplicats(prev => { const n = new Set(prev); n.delete(index); return n; });
  };

  const selectedIds = new Set(allocations.map(a => a.projecte_id));
  const availableProj = projectes.find(p => p.actiu && !p.justificacio_presentada && !selectedIds.has(p.id));

  const handleAddRow = () => {
    if (!availableProj) return;
    const totalCurrentPercent = allocations.reduce((acc, c) => acc + c.percentatge, 0);
    const remainingPercent = Math.max(0, round4(100 - totalCurrentPercent - nsPct));
    setAllocations(closeTo100([
      ...allocations,
      {
        projecte_id: availableProj.id,
        percentatge: remainingPercent,
        import: importFromPercent(remainingPercent),
        observacions: ""
      }
    ]));
  };

  const handleRemoveRow = (index: number) => {
    setAllocations(prev => closeTo100(prev.filter((_, i) => i !== index)));
    setAplicats(new Set());
  };

  const handleSet100 = (index: number) => {
    updateRow(index, { percentatge: 100, import: totalImputable });
  };

  const handleSetRemaining = (index: number) => {
    const otherPercents = allocations.reduce((acc, c, i) => i === index ? acc : acc + c.percentatge, 0);
    const otherImports = allocations.reduce((acc, c, i) => i === index ? acc : acc + c.import, 0);
    const rem = Math.max(0, round4(100 - otherPercents - nsPct));
    // Remaining amount computed in € so that the row closes the invoice to the cent
    const nsImp = nsPct > 0 ? importFromPercent(nsPct) : 0;
    updateRow(index, { percentatge: rem, import: rem === 0 ? 0 : round2(totalImputable - otherImports - nsImp) });
  };

  const totalImputatPercent = round2(allocations.reduce((acc, c) => acc + c.percentatge, 0));
  const totalImputatImport = round2(allocations.reduce((acc, c) => acc + c.import, 0));
  // Same rule as the store: at 100% the not eligible part takes what the projects leave
  const totalAssignatPercent = round2(totalImputatPercent + nsPct);
  const nsImport = nsPct <= 0 ? 0
    : percentCents(totalAssignatPercent) === 10000 ? round2(totalImputable - totalImputatImport)
    : importFromPercent(nsPct);
  const romanent = round2(totalImputable - totalImputatImport - nsImport);

  const handleNsPercent = (val: number) => setNsPct(Math.max(0, Number.isFinite(val) ? round4(val) : 0));
  const handleNsImport = (val: number) => {
    if (totalImputable === 0) return setNsPct(0);
    setNsPct(Math.max(0, round4((Math.abs(Number.isFinite(val) ? val : 0) / Math.abs(totalImputable)) * 100)));
  };
  const handleNsRestant = () => setNsPct(Math.max(0, round4(100 - totalImputatPercent)));

  // Billed period (supplies, insurance...) read from the A3 description: suggestion per project, to confirm
  const periodeFacturat = useMemo(() => extreurePeriodeFacturat(despesaActual.descripcio_linia), [despesaActual.descripcio_linia]);
  const suggerimentDe = (row: AllocationRow) => {
    const p = projectes.find(item => item.id === row.projecte_id);
    return p ? suggerimentPeriode(periodeFacturat, parsePeriode(p.dates_text)) : null;
  };
  const hiHaSuggeriment = allocations.some(r => suggerimentDe(r));
  const suggerimentRevisat = periodeFacturatRevisat(despesaActual, periodeFacturat);
  const fmtPct2 = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const aplicarSuggeriment = (index: number) => {
    const row = allocations[index];
    const s = suggerimentDe(row);
    if (!s || aplicats.has(index)) return;
    const nou = round4((row.percentatge * s.pctDins) / 100);
    const fora = round4(row.percentatge - nou);
    updateRow(index, { percentatge: nou, import: importFromPercent(nou) });
    setNsPct(prev => round4(prev + fora));
    if (!nsMotiu.trim()) {
      setNsMotiu(`Període facturat ${formatDateCa(s.periode.desde)}–${formatDateCa(s.periode.fins)}: ${s.diesTotal - s.diesDins} de ${s.diesTotal} dies fora del període de ${codiProjecte(row.projecte_id)}`);
    }
    setAplicats(prev => new Set(prev).add(index));
  };

  // Same criterion as the store (whole hundredths of a percent)
  const cents = percentCents(totalAssignatPercent);
  const isExact100 = cents === 10000;
  const isOver100 = cents > 10000;
  const isUnder100 = cents < 10000;

  const projectCounts = new Map<string, number>();
  allocations.forEach(a => projectCounts.set(a.projecte_id, (projectCounts.get(a.projecte_id) || 0) + 1));
  const hasDuplicates = Array.from(projectCounts.values()).some(n => n > 1);
  const hasEmptyProject = allocations.some(a => !a.projecte_id && (a.percentatge > 0 || a.import !== 0));
  const saveBlockReason = isOver100
    ? "La suma (projectes i no subvencionable) supera el 100%: ajusta el repartiment abans de guardar."
    : hasDuplicates
      ? "Hi ha un projecte repetit en més d'una línia: uneix-les en una sola."
      : hasEmptyProject
        ? "Hi ha una línia sense projecte seleccionat."
        : null;

  // Warnings per row (they don't block saving): invoice outside the project's period, budget reached or exceeded.
  // The budget counts what the project already has from the other invoices plus this row.
  const importedByOthers = useMemo(
    () => imputatPerProjecte(imputacions.filter(imp => imp.despesa_id !== despesa.id)),
    [imputacions, despesa.id]
  );
  const rowWarnings = (row: AllocationRow): { level: "info" | "warn" | "danger"; text: string }[] => {
    const p = projectes.find(item => item.id === row.projecte_id);
    if (!p) return [];
    const warnings: { level: "info" | "warn" | "danger"; text: string }[] = [];
    const periode = parsePeriode(p.dates_text);
    if (isOutsidePeriode(despesa.data_emissio, periode)) {
      // Once the exceptional imputation has been reviewed (Informes), it's only a note, not a warning
      const guardada = imputacions.find(imp => imp.despesa_id === despesa.id && imp.projecte_id === p.id);
      warnings.push(guardada && foraPeriodeRevisat(guardada, despesa, p)
        ? {
            level: "info",
            text: `Imputació excepcional fora del període de ${p.codi} (${formatPeriode(periode)}), ja revisada.`,
          }
        : {
            level: "warn",
            text: `La data de la factura (${formatDateCa(despesa.data_emissio)}) és fora del període de justificació de ${p.codi} (${formatPeriode(periode)}). Aquesta despesa podria no ser elegible.`,
          });
    }
    const ex = execucioOf(p.pressupost_total, (importedByOthers.get(p.id) || 0) + row.import);
    const fmt = (n: number) => n.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (ex.estat === "excedit") {
      warnings.push({
        level: "danger",
        text: `Amb aquesta imputació ${p.codi} superaria el seu pressupost: ${fmt(ex.imputat)} € sobre ${fmt(ex.pressupost)} € (${fmt(ex.pct)}%).`,
      });
    } else if (ex.estat === "alerta") {
      warnings.push({
        level: "warn",
        text: `Amb aquesta imputació ${p.codi} arribaria al ${fmt(ex.pct)}% del seu pressupost (queden ${fmt(ex.disponible)} €).`,
      });
    }
    return warnings;
  };

  const codiProjecte = (id: string) => projectes.find(p => p.id === id)?.codi || id;

  const handleSave = () => {
    if (saveBlockReason) return;
    // Not saved (read-only, submitted project...): keep the dialog open with what was typed
    if (saveImputacions(despesa.id, allocations.map(({ original_projecte_id: _o, ...a }) => a), comentariGlobal, { percentatge: nsPct, motiu: nsMotiu }, hiHaSuggeriment && periodeFacturat ? periodeFacturat : undefined)) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl overflow-hidden my-8 animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
          <div>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
              {despesa.partida_id || "SENSE PARTIDA"}
            </span>
            <h3 className="text-base font-bold text-slate-900 mt-1">
              Imputar Factura a Projectes
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Invoice Summary Card */}
        <div className="p-6 bg-slate-50 border-b border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500 font-medium">Proveïdor / CIF</p>
              <p className="text-sm font-bold text-slate-900">{despesa.proveidor}</p>
              <p className="text-xs text-slate-600 font-mono">{despesa.cif || "Sense CIF"}</p>
            </div>

            <div className="text-right">
              <p className="text-xs text-slate-500 font-medium">Cost total a imputar (base + IVA)</p>
              <p className="text-2xl font-black text-slate-900">
                {totalImputable.toLocaleString("ca-ES", { minimumFractionDigits: 2 })} €
              </p>
              <p className="text-xs text-slate-500">
                Base: {despesa.base_imposable.toFixed(2)} € | IVA: {despesa.iva.toFixed(2)} €
                {despesa.irpf ? ` | Total factura (−IRPF ${despesa.irpf.toFixed(2)} €): ${despesaActual.total_factura.toFixed(2)} €` : ""}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t border-slate-200 text-slate-600">
            <div>
              <span className="text-slate-400 block">Núm. Factura:</span>
              <span className="font-semibold">{despesa.factura || "-"}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Doc A3 / Apunt:</span>
              <span className="font-semibold">{despesa.ndoc_a3}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Data Emissió:</span>
              <span className="font-semibold">{formatDateCa(despesa.data_emissio)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Pis / Immoble:</span>
              <span className="font-semibold">{despesa.pis || "-"}</span>
            </div>
          </div>

          {periodeFacturat && (
            <p className="text-xs text-slate-600">
              <span className="text-slate-400">Període facturat (segons la descripció d&apos;A3):</span>{" "}
              <strong>{formatDateCa(periodeFacturat.desde)} – {formatDateCa(periodeFacturat.fins)}</strong>{" "}
              ({diesPeriode(periodeFacturat.desde, periodeFacturat.fins)} dies)
            </p>
          )}

          {despesaActual.modificat_a3 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-xs font-bold text-amber-900 mb-1">L&apos;A3 ha canviat aquesta factura (en guardar la imputació quedarà revisada)</p>
              <CanvisA3Llista canvis={despesaActual.canvis_a3} actual={despesaActual} />
            </div>
          )}

          {despesa.descripcio_linia && (
            <p className="text-xs text-slate-500 italic bg-white p-2 rounded-lg border border-slate-200/60">
              "{despesa.descripcio_linia}"
            </p>
          )}
        </div>

        {/* Project Allocations Form */}
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Desglossament d'Imputació a Projectes
            </h4>
            <button
              onClick={handleAddRow}
              disabled={!availableProj}
              title={availableProj ? undefined : "Tots els projectes actius ja tenen una línia"}
              className="disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center space-x-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Afegir Projecte</span>
            </button>
          </div>

          {allocations.map((row, idx) => {
            // The amounts of a submitted justification can't change (the store refuses it too)
            const bloquejada = !!row.original_projecte_id && row.projecte_id === row.original_projecte_id && Boolean(projectes.find(p => p.id === row.projecte_id)?.justificacio_presentada);
            return (
            <fieldset key={idx} disabled={bloquejada} className="p-4 rounded-xl bg-white border border-slate-200 shadow-sm space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                
                {/* Project selector */}
                <div className="sm:col-span-6">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Projecte / Subvenció</label>
                  <select
                    value={row.projecte_id}
                    onChange={(e) => handleProjectChange(idx, e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                  >
                    {!row.projecte_id && <option value="">— Selecciona un projecte —</option>}
                    {sortProjectes(projectes.filter(p => (p.actiu && !p.justificacio_presentada) || p.id === row.projecte_id)).map(p => (
                      <option key={p.id} value={p.id}>
                        {p.codi} — {p.financador ? `[${p.financador}]` : ""} {p.area ? `(${p.area})` : ""}{p.actiu ? "" : " (TANCAT)"}
                      </option>
                    ))}
                    {row.projecte_id && !projectes.some(p => p.id === row.projecte_id) && (
                      <option value={row.projecte_id}>{row.projecte_id} (no existeix)</option>
                    )}
                  </select>
                  {row.original_projecte_id && row.projecte_id !== row.original_projecte_id && !allocations.some(a => a.projecte_id === row.original_projecte_id) && (
                    <p role="alert" className="mt-1 text-[11px] font-medium text-amber-800">
                      Substitueix la imputació desada a {codiProjecte(row.original_projecte_id)}. Per repartir la factura entre projectes, torna a {codiProjecte(row.original_projecte_id)} i fes servir «Afegir Projecte».
                    </p>
                  )}
                </div>

                {/* Percentage input */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-500 mb-1">% Imputat</label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.percentatge}
                      onChange={(e) => handlePercentChange(idx, parseFloat(e.target.value) || 0)}
                      className="w-full pl-3 pr-6 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-bold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                    <Percent className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3" />
                  </div>
                </div>

                {/* Amount input */}
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-500 mb-1">Import (€){totalImputable < 0 ? " · abonament" : ""}</label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={Math.abs(row.import)}
                      onChange={(e) => handleImportChange(idx, parseFloat(e.target.value) || 0)}
                      className="w-full pl-3 pr-6 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-bold text-emerald-700 focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                    />
                    <Euro className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3" />
                  </div>
                </div>

                {/* Remove button */}
                <div className="sm:col-span-1 flex justify-end pt-5 sm:pt-0">
                  <button
                    onClick={() => handleRemoveRow(idx)}
                    disabled={allocations.length <= 1}
                    className="p-2 text-slate-400 hover:text-rose-600 disabled:opacity-30 disabled:hover:text-slate-400 rounded-lg transition-colors"
                    title="Eliminar línia"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Quick action buttons & remarks */}
              <div className="flex items-center justify-between pt-1 text-xs">
                <div className="flex space-x-2">
                  <button
                    onClick={() => handleSet100(idx)}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium transition-colors"
                  >
                    Assignar 100%
                  </button>
                  <button
                    onClick={() => handleSetRemaining(idx)}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-600 font-medium transition-colors"
                  >
                    Omplir restant
                  </button>
                </div>
              </div>

              {bloquejada && (
                <p className="p-2.5 rounded-lg border text-xs bg-sky-50 border-sky-200 text-sky-900 flex items-start space-x-2">
                  <Lock className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  <span>La justificació de {codiProjecte(row.projecte_id)} ja està presentada: aquest import no es pot canviar.</span>
                </p>
              )}

              {(() => {
                const s = suggerimentDe(row);
                if (!s || bloquejada) return null;
                const codi = codiProjecte(row.projecte_id);
                const aplicat = aplicats.has(idx);
                return (
                  <div role="status" className="p-2.5 rounded-lg border text-xs bg-sky-50 border-sky-200 text-sky-900 space-y-2">
                    <p>
                      Període facturat {formatDateCa(s.periode.desde)} – {formatDateCa(s.periode.fins)} ({s.diesTotal} dies):{" "}
                      {s.diesDins === 0
                        ? <>cap dia és dins del període de {codi}.</>
                        : <>{s.diesDins} dies dins del període de {codi} ({fmtPct2(s.pctDins)}%).</>}
                      {" "}<strong>Suggeriment:</strong> imputar a {codi} el {fmtPct2(s.pctDins)}% d&apos;aquesta línia i passar la resta a no subvencionable.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => aplicarSuggeriment(idx)}
                        disabled={aplicat}
                        className="px-2 py-0.5 rounded bg-white border border-sky-300 hover:bg-sky-100 text-sky-900 font-semibold transition-colors disabled:opacity-50 disabled:cursor-default"
                      >
                        {aplicat ? "Suggeriment aplicat" : "Aplicar suggeriment"}
                      </button>
                      <span className="text-sky-800/80">
                        {aplicat
                          ? "Reviseu els valors i deseu per confirmar-ho."
                          : suggerimentRevisat
                            ? "Ja es va revisar: en desar es manté el que hi hagi."
                            : "És una proposta: es pot aplicar o modificar abans de desar."}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {rowWarnings(row).map((w, wi) => (
                <div
                  key={wi}
                  role="status"
                  className={`p-2.5 rounded-lg border text-xs flex items-start space-x-2 ${
                    w.level === "danger" ? "bg-rose-50 border-rose-200 text-rose-800"
                      : w.level === "info" ? "bg-slate-50 border-slate-200 text-slate-600"
                      : "bg-amber-50 border-amber-200 text-amber-800"
                  }`}
                >
                  {w.level === "info"
                    ? <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-slate-500" />
                    : <AlertTriangle className={`w-3.5 h-3.5 flex-shrink-0 mt-0.5 ${w.level === "danger" ? "text-rose-600" : "text-amber-600"}`} />}
                  <span>{w.text}</span>
                </div>
              ))}
            </fieldset>
            );
          })}

          {/* Not eligible share */}
          <fieldset className="p-4 rounded-xl bg-violet-50/60 border border-violet-200 space-y-3">
            <legend className="sr-only">Part no subvencionable</legend>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <p className="text-xs font-bold text-violet-900">Part no subvencionable</p>
                <p className="text-[11px] text-violet-800/80 mt-0.5">
                  La part de la factura que no es pot imputar a cap projecte (per exemple, mesos fora del període subvencionat). No compta com a pendent d&apos;imputar.
                </p>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="ns-pct" className="block text-xs font-medium text-slate-500 mb-1">% No subv.</label>
                <div className="relative">
                  <input
                    id="ns-pct"
                    type="number"
                    step="0.01"
                    min="0"
                    value={nsPct}
                    onChange={(e) => handleNsPercent(parseFloat(e.target.value) || 0)}
                    className="w-full pl-3 pr-6 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-bold text-slate-900 focus:ring-2 focus:ring-violet-400 focus:outline-none"
                  />
                  <Percent className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3" />
                </div>
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="ns-imp" className="block text-xs font-medium text-slate-500 mb-1">Import no subv. (€)</label>
                <div className="relative">
                  <input
                    id="ns-imp"
                    type="number"
                    step="0.01"
                    min="0"
                    value={Math.abs(nsImport)}
                    onChange={(e) => handleNsImport(parseFloat(e.target.value) || 0)}
                    className="w-full pl-3 pr-6 py-2 rounded-lg border border-slate-300 text-xs sm:text-sm font-bold text-violet-800 focus:ring-2 focus:ring-violet-400 focus:outline-none"
                  />
                  <Euro className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-3" />
                </div>
              </div>
              <div className="sm:col-span-1" />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleNsRestant}
                className="px-2 py-0.5 rounded bg-white border border-violet-200 hover:bg-violet-100 text-violet-800 font-medium transition-colors"
              >
                Omplir restant
              </button>
              {nsPct > 0 && (
                <button
                  type="button"
                  onClick={() => setNsPct(0)}
                  className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 font-medium transition-colors"
                >
                  Treure
                </button>
              )}
              <input
                type="text"
                value={nsMotiu}
                onChange={(e) => setNsMotiu(e.target.value)}
                placeholder="Motiu (ex.: 2 dels 3 mesos són fora del període subvencionat)"
                aria-label="Motiu de la part no subvencionable"
                className="flex-1 min-w-[14rem] px-3 py-1.5 rounded-lg border border-slate-300 text-xs focus:ring-2 focus:ring-violet-400 focus:outline-none bg-white"
              />
            </div>
          </fieldset>

          {/* Validation & Audit Bar */}
          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between text-xs sm:text-sm font-medium p-3 rounded-xl bg-slate-100 border border-slate-200">
              <span className="text-slate-600">Total Imputat:</span>
              <div className="text-right">
                <span className={`font-bold text-base ${isOver100 ? "text-rose-600" : isExact100 ? "text-emerald-600" : "text-amber-600"}`}>
                  {totalImputatImport.toFixed(2)} € ({totalImputatPercent.toFixed(2)}%)
                </span>
                {nsPct > 0 && (
                  <span className="block text-xs text-violet-700 font-normal">
                    No subvencionable: {nsImport.toFixed(2)} € ({nsPct.toFixed(2)}%)
                  </span>
                )}
                {isUnder100 && (
                  <span className="block text-xs text-slate-500 font-normal">
                    Pendent d'imputar: {romanent.toFixed(2)} € ({Math.max(0, 100 - totalAssignatPercent).toFixed(2)}%)
                  </span>
                )}
              </div>
            </div>

            {/* Banner based on allocation state */}
            {isExact100 && Math.abs(romanent) > 0.05 && (
              <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center space-x-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span>
                  Els percentatges sumen el 100%, però els imports {romanent > 0 ? "no arriben al" : "superen el"} cost de la factura: {romanent > 0 ? "falten" : "sobren"} {Math.abs(romanent).toFixed(2)} €. Passa quan l&apos;A3 canvia el cost d&apos;una factura que ja s&apos;ha presentat.
                </span>
              </div>
            )}
            {isExact100 && Math.abs(romanent) <= 0.05 && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center space-x-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>{nsPct > 0 ? "Factura completa: la part imputada als projectes i la no subvencionable sumen el 100%." : "Imputació perfecta: la totalitat de la factura està assignada al 100%."}</span>
              </div>
            )}

            {isUnder100 && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center space-x-2">
                <Info className="w-4 h-4 text-amber-600 flex-shrink-0" />
                <span>
                  Imputació parcial ({totalAssignatPercent.toFixed(2)}%): {romanent.toFixed(2)} € queden pendents d&apos;imputar. Si aquesta part no es pot imputar a cap projecte, indiqueu-la com a no subvencionable.
                </span>
              </div>
            )}

            {isOver100 && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs flex items-center space-x-2 animate-pulse">
                <AlertTriangle className="w-5 h-5 text-rose-600 flex-shrink-0" />
                <div>
                  <p className="font-bold">⚠️ La suma supera el 100% ({totalAssignatPercent.toFixed(2)}%)</p>
                  <p className="text-rose-700 mt-0.5">
                    No es pot imputar més del total de la factura: redueix algun percentatge o import per poder guardar.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Audit Note / Justification rationale */}
          <div className="pt-2 border-t border-slate-200">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center justify-between">
              <span>Comentari o Nota d'Auditoria per a l'Historial (Opcional):</span>
              <span className="text-[11px] font-normal text-slate-400">Es registrarà a l'Historial de Canvis</span>
            </label>
            <textarea
              rows={2}
              value={comentariGlobal}
              onChange={(e) => setComentariGlobal(e.target.value)}
              placeholder="Ex: Criteri pactat amb la intervenció municipal, factura compartida al 50% entre APROP22 i fons propis..."
              className="w-full text-xs sm:text-sm px-3 py-2 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white placeholder:text-slate-400"
            />
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50/50">
          {saveBlockReason && (
            <span className="text-xs text-rose-700 mr-auto">{saveBlockReason}</span>
          )}
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-200 transition-colors"
          >
            Cancel·lar
          </button>
          <button
            onClick={handleSave}
            disabled={!!saveBlockReason}
            className="disabled:bg-slate-300 disabled:cursor-not-allowed px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
          >
            Guardar Imputació
          </button>
        </div>
      </div>
    </div>
  );
}
