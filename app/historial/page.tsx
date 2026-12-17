"use client";

import React, { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { History, ShieldCheck } from "lucide-react";
import HistorialPanel from "@/components/HistorialPanel";
import PermisosPanel from "@/components/PermisosPanel";

type Pestanya = "historial" | "permisos";

const PESTANYES: { id: Pestanya; label: string; icon: React.ElementType }[] = [
  { id: "historial", label: "Historial de Canvis", icon: History },
  { id: "permisos", label: "Permisos", icon: ShieldCheck },
];

// One page for the change log and the permissions: the tab lives in ?tab=
// so a link (or the old /permisos address) can open the right one.
function HistorialIPermisos() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const activa: Pestanya = searchParams.get("tab") === "permisos" ? "permisos" : "historial";

  const obrir = (id: Pestanya) => {
    router.replace(id === "historial" ? pathname : `${pathname}?tab=${id}`, { scroll: false });
  };

  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Historial i Permisos" className="inline-flex p-1 rounded-xl bg-slate-100 border border-slate-200 gap-1">
        {PESTANYES.map(({ id, label, icon: Icon }) => {
          const seleccionada = id === activa;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={seleccionada}
              aria-controls={`panel-${id}`}
              onClick={() => obrir(id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                seleccionada ? "bg-white text-emerald-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`panel-${activa}`} aria-labelledby={`tab-${activa}`}>
        {activa === "permisos" ? <PermisosPanel /> : <HistorialPanel />}
      </div>
    </div>
  );
}

export default function HistorialPage() {
  return (
    <Suspense fallback={null}>
      <HistorialIPermisos />
    </Suspense>
  );
}
