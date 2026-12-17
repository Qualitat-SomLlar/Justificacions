"use client";

import React, { useState, useMemo, useEffect } from "react";
import { Search, Plus, Trash2, ArrowUpDown, ArrowUp, ArrowDown, AlertTriangle, X } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { Equivalencia } from "@/lib/types";
import { ORDENAR_PER_OPCIONS } from "@/lib/exporter";
import { sortPartides } from "@/lib/sort";

type SortField = "compte" | "descripcio" | "partida_id";
type SortOrder = "asc" | "desc";

export default function EquivalenciesPage() {
  const { 
    equivalencies, 
    partides, 
    despeses, 
    addEquivalencia, 
    deleteEquivalencia,
    setOrdenarPerEquivalencia,
    assignPartidaToCompte,
    reloadSeedData,
    ordreCatalegPendent,
    aplicarOrdreCataleg,
    modeConsulta
  } = useJustificacions();

  const handleAplicarOrdre = () => {
    if (
      confirm(
        `Vols aplicar l'ordre d'exportació del catàleg a ${ordreCatalegPendent.length} comptes que encara no en tenen?\n\n` +
        "Els comptes que ja tenen un ordre triat no es modifiquen."
      )
    ) {
      aplicarOrdreCataleg();
    }
  };

  const [searchTerm, setSearchTerm] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [compteInput, setCompteInput] = useState("");
  const [descripcioInput, setDescripcioInput] = useState("");
  const [partidaDestiInput, setPartidaDestiInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  // Only active partides can be chosen as new destinations
  const partidesActives = useMemo(() => sortPartides(partides.filter(p => p.activa !== false)), [partides]);

  const openCreateModal = () => {
    setCompteInput("");
    setDescripcioInput("");
    setPartidaDestiInput("");
    setFormError(null);
    setIsModalOpen(true);
  };

  // Close modal with Escape
  useEffect(() => {
    if (!isModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsModalOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isModalOpen]);

  // Sorting state
  const [sortField, setSortField] = useState<SortField>("compte");
  const [sortOrder, setSortOrder] = useState<SortOrder>("asc");

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortOrder("asc");
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return <ArrowUpDown className="w-3.5 h-3.5 text-slate-300 ml-1 inline" />;
    }
    return sortOrder === "asc" ? (
      <ArrowUp className="w-3.5 h-3.5 text-emerald-600 ml-1 inline" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 text-emerald-600 ml-1 inline" />
    );
  };

  // Unmapped accounts in currently imported despeses
  const unmappedAccounts = useMemo(() => {
    const map = new Map<string, { desc: string; count: number }>();
    despeses.forEach(d => {
      if (d.partida_id === "SENSE_CORRESPONDENCIA" && d.compte_despesa) {
        if (!map.has(d.compte_despesa)) {
          map.set(d.compte_despesa, { desc: d.descripcio_compte, count: 0 });
        }
        map.get(d.compte_despesa)!.count++;
      }
    });
    return Array.from(map.entries()).map(([compte, data]) => ({
      compte,
      descripcio: data.desc,
      count: data.count,
    }));
  }, [despeses]);

  // Selected quick assignments for unmapped
  const [quickAssignMap, setQuickAssignMap] = useState<{ [compte: string]: string }>({});

  const handleQuickAssign = (compte: string) => {
    const targetPartida = quickAssignMap[compte];
    if (!targetPartida) {
      alert("Tria primer la partida destí per a aquest compte.");
      return;
    }
    assignPartidaToCompte(compte, targetPartida);
    setQuickAssignMap(prev => {
      const next = { ...prev };
      delete next[compte];
      return next;
    });
  };

  const handleRestoreCatalog = () => {
    if (
      confirm(
        "Vols restaurar el catàleg original?\n\n" +
        "Es tornaran a posar els valors originals de les partides, equivalències i projectes del catàleg de Som Llar " +
        "(es desfaran els canvis que s'hi hagin fet).\n\n" +
        "Els elements creats pels usuaris es mantenen."
      )
    ) {
      reloadSeedData();
    }
  };

  const handleDeleteEquivalencia = (eq: Equivalencia) => {
    if (
      confirm(
        `Vols eliminar l'equivalència del compte ${eq.compte} → ${eq.partida_id}?\n\n` +
        "Les factures ja importades mantenen la partida actual; les noves importacions d'aquest compte quedaran sense correspondència."
      )
    ) {
      deleteEquivalencia(eq.compte);
    }
  };

  const handleCreateEquivalencia = (e: React.FormEvent) => {
    e.preventDefault();
    if (!compteInput.trim()) return;
    if (!partidaDestiInput) {
      setFormError("Cal triar la partida destí.");
      return;
    }

    addEquivalencia({
      compte: compteInput.trim(),
      descripcio: descripcioInput.trim(),
      partida_id: partidaDestiInput,
    });

    setCompteInput("");
    setDescripcioInput("");
    setPartidaDestiInput("");
    setFormError(null);
    setIsModalOpen(false);
  };

  const filtered = useMemo(() => {
    return equivalencies.filter(eq => {
      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase();
      return (
        eq.compte.toLowerCase().includes(term) ||
        eq.descripcio.toLowerCase().includes(term) ||
        eq.partida_id.toLowerCase().includes(term)
      );
    });
  }, [equivalencies, searchTerm]);

  // Sorted equivalencies
  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      const valA = String(a[sortField] || "").toLowerCase();
      const valB = String(b[sortField] || "").toLowerCase();
      if (valA < valB) return sortOrder === "asc" ? -1 : 1;
      if (valA > valB) return sortOrder === "asc" ? 1 : -1;
      return 0;
    });
  }, [filtered, sortField, sortOrder]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">
            Mapeig de Comptes A3 &rarr; Partides DD_...
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Correspondència entre els comptes comptables d'A3 i les partides de despesa directa.
          </p>
        </div>

        <div className="flex items-center space-x-3">
          {ordreCatalegPendent.length > 0 && (
            <button
              data-edicio onClick={handleAplicarOrdre}
              className="px-3 py-2 rounded-xl text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors"
              title="Copia l'ordre d'exportació del catàleg als comptes que encara no en tenen"
            >
              <ArrowUpDown className="w-3.5 h-3.5 inline mr-1" />
              Aplicar ordre del catàleg ({ordreCatalegPendent.length})
            </button>
          )}
          <button
            data-edicio onClick={handleRestoreCatalog}
            className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
            title="Restaura els valors originals de partides, equivalències i projectes (manté els elements creats)"
          >
            Restaurar Catàleg Original
          </button>
          <button
            data-edicio onClick={openCreateModal}
            className="inline-flex items-center space-x-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-sm shadow-sm transition-all"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Equivalència</span>
          </button>
        </div>
      </div>

      {/* Unmapped accounts alert banner & quick resolver */}
      {unmappedAccounts.length > 0 && (
        <div className="p-5 rounded-2xl bg-rose-50 border border-rose-200 space-y-4">
          <div className="flex items-center space-x-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 flex-shrink-0" />
            <div>
              <h3 className="text-sm font-bold text-rose-900">
                Hi ha {unmappedAccounts.length} compte(s) d'A3 sense partida assignada ("Sense Correspondència")
              </h3>
              <p className="text-xs text-rose-700 mt-0.5">
                Assigna la partida destí aquí sota per corregir automàticament totes les despeses afectades amb 1 sol clic:
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {unmappedAccounts.map((item) => (
              <div key={item.compte} className="bg-white p-3 rounded-xl border border-rose-200 shadow-sm flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-mono font-bold text-slate-900">{item.compte}</span>
                  <span className="text-slate-500 block truncate max-w-[200px]" title={item.descripcio}>
                    {item.descripcio || "Sense descripció"}
                  </span>
                  <span className="text-[10px] text-rose-600 font-semibold">{item.count} factures afectades</span>
                </div>

                <div className="flex items-center space-x-2">
                  <select
                    value={quickAssignMap[item.compte] || ""}
                    data-edicio
                    onChange={(e) => setQuickAssignMap({ ...quickAssignMap, [item.compte]: e.target.value })}
                    aria-label={`Partida destí per al compte ${item.compte}`}
                    className="px-2 py-1.5 rounded-lg border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none max-w-[150px]"
                  >
                    <option value="" disabled>— Tria partida —</option>
                    {partidesActives.map(p => (
                      <option key={p.id} value={p.id}>
                        {p.codi}
                      </option>
                    ))}
                  </select>
                  <button
                    data-edicio onClick={() => handleQuickAssign(item.compte)}
                    disabled={!quickAssignMap[item.compte]}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold text-xs shadow-sm whitespace-nowrap transition-colors"
                  >
                    Assignar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            placeholder="Cercar per número de compte, descripció..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-slate-50/50"
          />
        </div>

        <div className="text-xs text-slate-500">
          Total de <strong>{equivalencies.length}</strong> comptes mapejats (ordenat per{" "}
          <strong>
            {sortField === "compte" && "Compte"}
            {sortField === "descripcio" && "Descripció"}
            {sortField === "partida_id" && "Partida Destí"}
          </strong>{" "}
          {sortOrder === "asc" ? "▲" : "▼"})
        </div>
      </div>

      {/* Equivalencies Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div className="overflow-x-auto max-h-[65vh]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="sticky top-0 bg-slate-50/90 z-10 border-b border-slate-200 select-none">
              <tr className="text-slate-600 font-semibold text-xs uppercase tracking-wider">
                <th 
                  onClick={() => handleSort("compte")}
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors"
                  title="Ordenar per Compte"
                >
                  <div className="flex items-center">
                    <span>Compte Despesa A3</span>
                    {renderSortIcon("compte")}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort("descripcio")}
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors"
                  title="Ordenar per Descripció"
                >
                  <div className="flex items-center">
                    <span>Descripció del Compte</span>
                    {renderSortIcon("descripcio")}
                  </div>
                </th>
                <th 
                  onClick={() => handleSort("partida_id")}
                  className="py-3.5 px-4 cursor-pointer hover:bg-slate-100 transition-colors"
                  title="Ordenar per Partida"
                >
                  <div className="flex items-center">
                    <span>Partida Destí (`DD_...`)</span>
                    {renderSortIcon("partida_id")}
                  </div>
                </th>
                <th className="py-3.5 px-4" title="Columna per la qual s'ordenen les factures d'aquest compte al full de la partida quan s'exporta a Excel">
                  Ordenar per (Excel)
                </th>
                <th className="py-3.5 px-4 text-right">Accions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sorted.map((eq, idx) => (
                <tr key={`${eq.compte}__${eq.partida_id}__${idx}`} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono font-bold text-slate-900">
                    {eq.compte}
                  </td>
                  <td className="py-3 px-4 text-slate-600">
                    {eq.descripcio || "-"}
                  </td>
                  <td className="py-3 px-4">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">
                      {eq.partida_id}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={eq.ordenar_per || ""}
                      disabled={modeConsulta}
                      onChange={(e) => setOrdenarPerEquivalencia(eq.compte, e.target.value)}
                      aria-label={`Columna per ordenar les factures del compte ${eq.compte} a l'exportació`}
                      className={`px-2 py-1 rounded-lg border text-xs focus:ring-2 focus:ring-emerald-500 focus:outline-none ${eq.ordenar_per ? "border-emerald-300 bg-emerald-50 text-emerald-800 font-semibold" : "border-slate-200 text-slate-400"}`}
                    >
                      <option value="">—</option>
                      {ORDENAR_PER_OPCIONS.map(col => (
                        <option key={col} value={col}>{col}</option>
                      ))}
                      {eq.ordenar_per && !(ORDENAR_PER_OPCIONS as readonly string[]).includes(eq.ordenar_per) && (
                        <option value={eq.ordenar_per}>{eq.ordenar_per}</option>
                      )}
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      data-edicio onClick={() => handleDeleteEquivalencia(eq)}
                      className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                      title="Eliminar equivalència"
                      aria-label={`Eliminar equivalència del compte ${eq.compte}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}

              {sorted.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">
                    No s'ha trobat cap equivalència amb aquest filtre.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal Add Equivalencia */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="equivalencia-modal-title"
            className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-200"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/50">
              <h3 id="equivalencia-modal-title" className="text-base font-bold text-slate-900">Nova Equivalència de Compte</h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                aria-label="Tancar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateEquivalencia} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Codi de Compte A3 *
                </label>
                <input
                  type="text"
                  required
                  placeholder="ex: 628200001"
                  value={compteInput}
                  onChange={(e) => setCompteInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Descripció del Compte
                </label>
                <input
                  type="text"
                  placeholder="ex: Electricitat Habitatges"
                  value={descripcioInput}
                  onChange={(e) => setDescripcioInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Partida Destí (`DD_...`) *
                </label>
                <select
                  required
                  value={partidaDestiInput}
                  onChange={(e) => { setPartidaDestiInput(e.target.value); setFormError(null); }}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                >
                  <option value="" disabled>— Tria partida —</option>
                  {partidesActives.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.codi}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1">
                  Si el compte ja té equivalència, s&apos;actualitzarà amb la nova partida. Les partides donades de baixa no es poden triar.
                </p>
              </div>

              {formError && (
                <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                  {formError}
                </div>
              )}

              <div className="flex items-center justify-end space-x-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs sm:text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors"
                >
                  Cancel·lar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition-colors"
                >
                  Crear Equivalència
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
