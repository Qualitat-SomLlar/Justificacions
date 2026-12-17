"use client";

import React, { useState } from "react";
import { Eye, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { useJustificacions } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { normEmail, validarEditors } from "@/lib/permisos";
import { ALLOWED_DOMAINS, isAllowedEmail } from "@/lib/access";

export default function PermisosPanel() {
  const { permisos, modeConsulta, desarPermisos } = useJustificacions();
  const { user } = useAuth();
  const jo = normEmail(user?.email);
  // null: not touched, shows what is saved
  const [esborrany, setEsborrany] = useState<string[] | null>(null);
  const [nou, setNou] = useState("");
  const [resultat, setResultat] = useState<{ ok: boolean; text: string } | null>(null);
  const [desant, setDesant] = useState(false);
  const llista = esborrany ?? permisos?.editors ?? [jo];

  const afegir = (e: React.FormEvent) => {
    e.preventDefault();
    const email = normEmail(nou);
    if (!email) return;
    if (!isAllowedEmail(email)) {
      setResultat({ ok: false, text: `«${email}» no té accés a la plataforma. Només s'hi poden afegir comptes ${ALLOWED_DOMAINS.map(d => `@${d}`).join(" o ")}.` });
      return;
    }
    setEsborrany(Array.from(new Set([...llista, email])));
    setNou("");
    setResultat(null);
  };

  const desar = async () => {
    const problema = validarEditors(llista, jo, isAllowedEmail);
    if (problema) {
      setResultat({ ok: false, text: problema });
      return;
    }
    if (
      !permisos &&
      !confirm(
        `Fins ara tots els comptes autoritzats poden editar.\n\nSi continues, només podran editar els comptes de la llista (${llista.length}) i la resta quedarà en mode consulta. Vols continuar?`
      )
    ) return;
    setDesant(true);
    const error = await desarPermisos(llista);
    setDesant(false);
    setResultat(error ? { ok: false, text: error } : { ok: true, text: "Permisos desats." });
    if (!error) setEsborrany(null);
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-black tracking-tight text-slate-900 flex items-center space-x-2">
          <ShieldCheck className="w-6 h-6 text-emerald-600" />
          <span>Permisos</span>
        </h1>
        <p className="text-sm text-slate-500 mt-1">Qui pot fer canvis i qui només pot consultar i descarregar.</p>
      </div>

      <div className={`p-4 rounded-2xl border text-sm flex items-start space-x-2 ${modeConsulta ? "bg-sky-50 border-sky-200 text-sky-900" : "bg-emerald-50 border-emerald-200 text-emerald-900"}`}>
        {modeConsulta ? <Eye className="w-5 h-5 flex-shrink-0" /> : <Pencil className="w-5 h-5 flex-shrink-0" />}
        <span>
          {modeConsulta
            ? "El teu compte és només de consulta: ho pots veure tot i descarregar els informes, però no fer canvis."
            : "El teu compte té permís d'edició."}
          {!permisos && " Encara no s'ha definit cap llista: ara mateix tots els comptes autoritzats poden editar."}
        </span>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
        <h2 className="text-base font-bold text-slate-900">Comptes que poden editar</h2>
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {llista.map(email => (
            <li key={email} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <span className="text-slate-800">
                {email}
                {email === jo && <span className="ml-2 text-xs text-slate-500">(el teu compte)</span>}
              </span>
              {email !== jo && (
                <button
                  data-edicio
                  onClick={() => setEsborrany(llista.filter(x => x !== email))}
                  className="p-1 text-slate-400 hover:text-rose-600 rounded"
                  aria-label={`Treure ${email} de la llista`}
                  title="Passarà a només consulta"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={afegir} className="flex gap-2" data-edicio>
          <input
            type="email"
            value={nou}
            onChange={e => setNou(e.target.value)}
            placeholder={`compte@${ALLOWED_DOMAINS[0]}`}
            aria-label="Correu del compte que podrà editar"
            className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 focus:outline-none"
          />
          <button type="submit" className="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-sm font-semibold text-slate-700">Afegir</button>
        </form>
        {resultat && (
          <p role={resultat.ok ? "status" : "alert"} className={`text-sm ${resultat.ok ? "text-emerald-700" : "text-rose-700"}`}>{resultat.text}</p>
        )}
        <div className="flex items-center justify-end gap-3" data-edicio>
          {esborrany && (
            <button onClick={() => { setEsborrany(null); setResultat(null); }} className="text-sm text-slate-500 hover:underline">Descartar</button>
          )}
          <button
            onClick={() => { void desar(); }}
            disabled={desant || (!esborrany && !!permisos)}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold"
          >
            {permisos ? "Desar canvis" : "Activar la llista"}
          </button>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        La resta de comptes autoritzats entren en mode consulta. Perquè el límit s&apos;apliqui també a la base de dades, i no només a la pantalla, cal tenir publicades les regles del fitxer firestore.rules.
      </p>
    </div>
  );
}
