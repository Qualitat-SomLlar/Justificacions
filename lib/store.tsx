"use client";

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Despesa, Imputacio, Projecte, Partida, Equivalencia, ImportSummary, LogEntry, LiniaPressupost, CampCorregible, ModeImputacioBloc } from "./types";
import { netejaLinies } from "./pressupost_linies";
import { aplicarAjustA3, findDesquadresDocument, planAjustosA3 } from "./factures";
import { corregirDespesa, desferCorreccio, despesaSegonsA3, reaplicarCorreccio, resumCorreccio } from "./correccions";
import { parseA3Excel, cleanStr } from "./parser";
import { exportJustificacionsExcel } from "./exporter";
import seedData from "./seed_data.json";
import { afegirImputacionsEnBloc, buildBulkImputacions, buildImputacions, recalcImputacionsForTotals, conservarRevisions, round2 } from "./imputacions";
import { acumularCanvisA3, CAMP_DESAPAREGUDA, detectarCanvisA3, marcarRevisada, resumCanvisA3 } from "./canvis_a3";
import { idsPresentats, importActualitzat, presentatsAfectats } from "./presentada";
import { Permisos, normEmail, potEditar, readPermisos, validarEditors } from "./permisos";
import { isAllowedEmail } from "./access";
import { canonicalPartidaId, findPartidaAliases } from "./partides";
import { centreCost, ExcelProjecte, newProjecteId, SyncFila } from "./projectes_sync";
import { auth, db } from "./firebase";
import { useAuth } from "./auth";
import {
  BUCKETS,
  BucketChanges,
  SCHEMA_VERSION,
  acquireMigrationLock,
  fetchSchemaMeta,
  fetchV1Buckets,
  fetchV2Buckets,
  subscribeBucket,
  subscribePermisos,
  subscribeSchemaMeta,
  writeChanges,
  writePermisos,
  writeMigration
} from "./firestore_sync";
import {
  countMissing,
  diffItems,
  estatFromPercent,
  hasChanges,
  percentCents,
  pickMigrationSource,
  splitByExercici,
  importImputable,
  importNoSubvencionable,
  pctNoSubvencionable
} from "./sync_utils";
import { formatDateCa } from "./periode";

/**
 * - checking: waiting for the Firebase session and the schema version
 * - local: no Firebase session (e.g. mode proves); data only in this browser
 * - migration_pending: Firestore still has an older format; data only in this browser until migrated
 * - synced: live sync with Firestore
 * - error: Firestore couldn't be reached; data only in this browser
 */
export type CloudStatus = "checking" | "local" | "migration_pending" | "synced" | "error";

export interface MigrationBucketPlan {
  bucket: string;
  label: string;
  remoteCount: number;
  localCount: number;
  resultCount: number;
  /** Items present only in the copy that is not used (they won't be migrated) */
  descartats: number;
  preferencia: "núvol" | "aquest navegador" | "cap" | "unió";
  items: any[];
  key: (item: any) => string;
}

export interface MigrationPlan {
  fromVersion: number;
  buckets: MigrationBucketPlan[];
}

/** Invoices and imputations of an exercici other than the active one (only read, for the project reports) */
export interface DadesExercici {
  exercici: number;
  despeses: Despesa[];
  imputacions: Imputacio[];
}

/** null: still loading; error: they could not be read */
export type AltresExercicis = DadesExercici[] | null | "error";

interface JustificacionsContextType {
  /** The signed-in account can only look (see lib/permisos.ts) */
  modeConsulta: boolean;
  /** Who can edit; null while the list has never been saved (everyone edits) */
  permisos: Permisos | null;
  /** Saves the list of editors; resolves with the reason when it was not saved */
  desarPermisos: (editors: string[]) => Promise<string | null>;
  /** Exercicis before and after the active one; loaded only while a screen asks for them */
  altresExercicis: AltresExercicis;
  demanarAltresExercicis: (demanar: boolean) => void;
  /** Marks A3 changes as reviewed; returns how many invoices (0 = not saved) */
  marcarCanvisRevisats: (despesaIds: string[], comentari?: string) => number;
  /** Marks (or unmarks) the justification of a project as submitted: its amounts are locked */
  setJustificacioPresentada: (projecteId: string, presentada: boolean, comentari?: string) => boolean;
  /** Marks (or unmarks) as reviewed imputations of invoices dated outside the period of the project */
  revisarForaPeriode: (items: { imputacio_id: string; exercici: number }[], projecteId: string, revisat: boolean) => boolean;
  despeses: Despesa[];
  imputacions: Imputacio[];
  projectes: Projecte[];
  partides: Partida[];
  equivalencies: Equivalencia[];
  historial: LogEntry[];
  isLoading: boolean;
  isCloudSynced: boolean;
  cloudStatus: CloudStatus;
  syncError: string | null;
  clearSyncError: () => void;
  prepareMigration: () => Promise<MigrationPlan>;
  runMigration: (plan: MigrationPlan) => Promise<void>;
  activeExercici: number;
  setActiveExercici: (y: number) => void;
  importA3File: (fileBuffer: ArrayBuffer, preferredSheet?: string, extraSheets?: string[], fileName?: string) => Promise<ImportSummary>;
  saveImputacions: (
    despesaId: string,
    allocations: { projecte_id: string; percentatge: number; import: number; observacions?: string }[],
    comentariGlobal?: string,
    noSubvencionable?: { percentatge: number; motiu?: string },
    periodeFacturatRevisat?: { desde: string; fins: string }
  ) => boolean;
  bulkAssignPartida: (despesaIds: string[], partidaId: string, comentaris?: string) => void;
  /** Moves the despeses whose partida is a catalog partida written another way to the catalog one */
  unificarPartides: () => number;
  /** mode "afegir" adds to what each invoice already has; returns how many changed and how many were skipped (over 100%) */
  bulkImputar: (despesaIds: string[], allocations: { projecte_id: string; percentatge: number }[], comentaris?: string, mode?: ModeImputacioBloc) => { canviades: number; excedides: number };
  importImputacionsTreball: (
    canvis: { despesa_id: string; allocations: { projecte_id: string; percentatge: number; import: number }[] }[],
    resum: { fitxer: string; sobreescrites: number; noves: number; avisos: string }
  ) => number;
  bulkResetImputacions: (despesaIds: string[], comentaris?: string) => void;
  /** Corrects fields of a despesa by hand (kept when A3 is uploaded again); false when it was not saved */
  corregirDespesa: (despesaId: string, valors: Partial<Record<CampCorregible, string | number>>, motiu: string) => boolean;
  /** Back to the A3 values of a corrected despesa; false when it was not saved */
  desferCorreccioDespesa: (despesaId: string) => boolean;
  /** Adds the cents that make the A3 documents of these despeses add up to their «Total document»; returns how many documents */
  quadrarDesquadresA3: (despesaIds: string[]) => number;
  bulkDeleteDespeses: (despesaIds: string[], comentaris?: string) => void;
  addProjecte: (p: Omit<Projecte, "id">) => boolean;
  updateProjecte: (p: Projecte) => void;
  /** Replaces the budget lines of the given projects; returns how many projects were saved (0 = refused) */
  setPressupostos: (assignacions: { projecte_id: string; linies: LiniaPressupost[] }[], origen: string) => number;
  deleteProjecte: (id: string) => void;
  setProjecteActiu: (id: string, actiu: boolean) => void;
  /** Updates/creates projects so the catalog follows the justification Excel */
  sincronitzarProjectes: (files: Pick<SyncFila, "excel" | "accio" | "projecteId">[]) => { actualitzats: number; creats: number };
  addPartida: (p: { codi: string; nom: string }, comentaris?: string) => boolean;
  updatePartida: (p: Partida, comentaris?: string) => void;
  /** `activa`: the state the user asked for (instead of toggling a possibly stale one) */
  toggleBaixaPartida: (id: string, comentaris?: string, activa?: boolean) => void;
  addEquivalencia: (eq: Equivalencia) => void;
  updateEquivalencia: (eq: Equivalencia) => void;
  deleteEquivalencia: (compte: string) => void;
  setOrdenarPerEquivalencia: (compte: string, columna: string) => void;
  /** Accounts without a sort column that have one in the initial catalog */
  ordreCatalegPendent: Equivalencia[];
  /** Copies the sort column of the initial catalog to the accounts that do not have one (never overwrites) */
  aplicarOrdreCataleg: () => number;
  assignPartidaToCompte: (compte: string, partidaId: string) => void;
  addManualLog: (titol: string, detall: string, comentaris?: string) => void;
  updateLogComentari: (logId: string, comentari: string) => void;
  deleteLogEntry: (logId: string) => void;
  exportToExcel: () => void;
  clearAllData: () => void;
  reloadSeedData: () => void;
}

/** A despesa as stored: estat / percentatge_total / import_total are computed from the imputacions. */
type StoredDespesa = Omit<Despesa, "estat" | "percentatge_total" | "import_total">;

const stripDerived = (d: Despesa | StoredDespesa): StoredDespesa => {
  const { estat, percentatge_total, import_total, ...rest } = d as Despesa;
  void estat; void percentatge_total; void import_total;
  return rest;
};

// Despeses i imputacions es guarden per exercici; el catàleg és compartit entre exercicis.
const LEGACY_EXERCICI = 2026;
const LEGACY_KEYS = {
  DESPESES: "somllar_despeses_v1",
  IMPUTACIONS: "somllar_imputacions_v1",
};
const despesesKey = (exercici: number) => `somllar_despeses_${exercici}_v1`;
const imputacionsKey = (exercici: number) => `somllar_imputacions_${exercici}_v1`;

const STORAGE_KEYS = {
  PROJECTES: "somllar_projectes_v1",
  PARTIDES: "somllar_partides_v1",
  EQUIVALENCIES: "somllar_equivalencies_v1",
  HISTORIAL: "somllar_historial_v1",
  PERMISOS: "somllar_permisos_v1",
};

/** localStorage can be full (~5 MB) or blocked: never let that break an action. */
let storageWarned = false;
function safeSetItem(key: string, value: unknown, onFull?: (msg: string) => void) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn("localStorage:", e);
    if (!storageWarned && onFull) {
      storageWarned = true;
      onFull("L'emmagatzematge local del navegador és ple o no està disponible: els canvis d'aquesta sessió podrien no conservar-se en aquest navegador.");
    }
  }
}

/** Reads a list from localStorage; corrupt or non-array values are ignored (and kept aside). */
function readLocal<T>(key: string): T[] | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed as T[];
    throw new Error("not an array");
  } catch (e) {
    console.warn(`localStorage: valor no vàlid a ${key}`, e);
    try {
      if (raw !== null) localStorage.setItem(`${key}_corrupte`, raw);
    } catch { /* ignore */ }
    return null;
  }
}

// Les dades anteriors a la separació per exercici sempre s'havien carregat com a 2026
function migrateLegacyExerciciKeys() {
  try {
    const pairs: [string, string][] = [
      [LEGACY_KEYS.DESPESES, despesesKey(LEGACY_EXERCICI)],
      [LEGACY_KEYS.IMPUTACIONS, imputacionsKey(LEGACY_EXERCICI)],
    ];
    for (const [legacyKey, newKey] of pairs) {
      const legacy = localStorage.getItem(legacyKey);
      if (legacy === null) continue;
      if (localStorage.getItem(newKey) === null) {
        localStorage.setItem(newKey, legacy);
      }
      localStorage.removeItem(legacyKey);
    }
  } catch (e) {
    console.warn("localStorage:", e);
  }
}

// Identity of each item
const KEYS = {
  despeses: (d: { id: string }) => d.id,
  imputacions: (i: Imputacio) => i.id,
  projectes: (p: Projecte) => p.id,
  partides: (p: Partida) => p.id,
  equivalencies: (e: Equivalencia) => e.compte,
  historial: (l: LogEntry) => l.id,
};

// Complete items only (see subscribeBucket)
const isText = (v: unknown) => typeof v === "string" && v !== "";
const VALID = {
  despeses: (d: any) => isText(d.id) && typeof d.total_factura === "number",
  imputacions: (i: any) => isText(i.id) && isText(i.despesa_id) && isText(i.projecte_id) && typeof i.percentatge === "number",
  projectes: (p: any) => isText(p.id) && isText(p.codi),
  partides: (p: any) => isText(p.id) && isText(p.codi),
  equivalencies: (e: any) => isText(e.compte),
  historial: (l: any) => isText(l.id) && isText(l.timestamp) && isText(l.titol),
};

/** Despeses with estat / percentatge_total / import_total computed from the imputacions. */
function ambTotals(stored: StoredDespesa[], imputacions: Imputacio[]): Despesa[] {
  const totals = new Map<string, { pct: number; imp: number }>();
  for (const imp of imputacions) {
    const t = totals.get(imp.despesa_id) || { pct: 0, imp: 0 };
    t.pct += imp.percentatge || 0;
    t.imp += imp.import || 0;
    totals.set(imp.despesa_id, t);
  }
  return stored.map(sd => {
    const t = totals.get(sd.id);
    const pct = t ? round2(t.pct) : 0;
    // What is marked as not eligible counts as assigned: projects + not eligible at 100% is complete
    return { ...sd, percentatge_total: pct, import_total: t ? round2(t.imp) : 0, estat: estatFromPercent(round2(pct + pctNoSubvencionable(sd))) };
  });
}

const sortHistorial = (items: LogEntry[]) =>
  [...items].sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0));

function describeFirestoreError(e: any): string {
  if (e?.code === "permission-denied") {
    return "Firestore ha denegat l'accés (permission-denied). Revisa les regles de seguretat i que hagis iniciat sessió amb un compte autoritzat.";
  }
  if (e?.code === "resource-exhausted") {
    return "S'ha superat la quota diària de Firestore (pla gratuït). Torna-ho a provar demà o amplia el pla.";
  }
  if (e?.code === "unavailable") {
    return "No hi ha connexió amb Firestore.";
  }
  return `Error de sincronització amb Firestore: ${e?.message || e}`;
}


const JustificacionsContext = createContext<JustificacionsContextType | null>(null);

export function JustificacionsProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  const [storedDespeses, setStoredDespeses] = useState<StoredDespesa[]>([]);
  const [imputacions, setImputacions] = useState<Imputacio[]>([]);
  const [projectes, setProjectes] = useState<Projecte[]>([]);
  const [partides, setPartides] = useState<Partida[]>([]);
  const [equivalencies, setEquivalencies] = useState<Equivalencia[]>([]);
  const [historial, setHistorial] = useState<LogEntry[]>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  // Exercici whose despeses/imputacions are in memory (null while loading)
  const [loadedExercici, setLoadedExercici] = useState<number | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>("checking");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [activeExercici, setActiveExercici] = useState<number>(2026);

  // Firestore writes only happen once the data is in the current format
  const cloudEnabled = cloudStatus === "synced";
  const cloudRef = useRef(false);
  cloudRef.current = cloudEnabled;
  const wasSyncedRef = useRef(false);
  if (cloudEnabled) wasSyncedRef.current = true;
  // Without the cloud (old format pending migration, or Firestore failing) any change would be
  // lost when the sync comes back: the app is read-only. Only the local mode (no Firebase) edits.
  // undefined: the list of editors has not arrived yet
  const [permisos, setPermisos] = useState<Permisos | null | undefined>(undefined);
  const modeConsulta = permisos !== undefined && !potEditar(user?.email, permisos);
  const readOnly = cloudStatus === "migration_pending" || cloudStatus === "error" || permisos === undefined || modeConsulta;
  const readOnlyRef = useRef(false);
  readOnlyRef.current = readOnly;
  const lastReadOnlyAlert = useRef(0);
  const refuseIfReadOnly = (): boolean => {
    if (!readOnlyRef.current) return false;
    if (Date.now() - lastReadOnlyAlert.current > 1500) {
      lastReadOnlyAlert.current = Date.now();
      alert(
        modeConsulta
          ? "El teu compte és només de consulta: no pot fer canvis. Si necessites editar, demana-ho a una persona amb permís d'edició."
          : permisos === undefined
          ? "Encara s'estan carregant els permisos del teu compte. Torna-ho a provar d'aquí a un moment."
          : cloudStatus === "migration_pending"
          ? "Les dades del núvol encara tenen el format antic: cal fer la migració («Revisar i migrar») abans de poder fer canvis."
          : "No hi ha connexió amb el núvol: l'aplicació és només de consulta fins que es resolgui. Recarrega la pàgina."
      );
    }
    return true;
  };

  const historialRef = useRef<LogEntry[]>([]);
  historialRef.current = historial;

  // The actions compute the next lists from the state of the last render. A commit made since
  // then (render still pending) would be overwritten, so a second one is refused instead.
  const commitSeq = useRef(0);
  const seqAtRender = commitSeq.current;
  // Set when commit refuses an action, so the log entry that follows is not written either
  const refusedRef = useRef(false);
  const markRefused = () => {
    refusedRef.current = true;
    queueMicrotask(() => { refusedRef.current = false; });
  };

  const reportSyncError = (e: any) => {
    console.warn("Firestore:", e);
    setSyncError(describeFirestoreError(e));
  };
  const warnStorage = (msg: string) => setSyncError(msg);
  // A listener refused by Firestore (permissions, quota): fall back to this browser's data
  const listenerFailed = (e: any) => {
    reportSyncError(e);
    setCloudStatus("error");
  };

  // Despeses with estat / percentatge_total / import_total computed from the imputacions.
  // `storedOf` maps each computed despesa back to its stored object (to detect unchanged items).
  const { despeses, storedOf } = useMemo(() => {
    const back = new WeakMap<Despesa, StoredDespesa>();
    const view = ambTotals(storedDespeses, imputacions);
    view.forEach((d, i) => back.set(d, storedDespeses[i]));
    return { despeses: view, storedOf: back };
  }, [storedDespeses, imputacions]);

  // 1. Catalog and historial from this browser (shared across exercicis)
  useEffect(() => {
    migrateLegacyExerciciKeys();
    setPartides(readLocal<Partida>(STORAGE_KEYS.PARTIDES) || (seedData.partidas as Partida[]));
    setEquivalencies(readLocal<Equivalencia>(STORAGE_KEYS.EQUIVALENCIES) || (seedData.equivalencies as Equivalencia[]));
    setProjectes(readLocal<Projecte>(STORAGE_KEYS.PROJECTES) || (seedData.projectes as Projecte[]));
    const storedHistorial = readLocal<LogEntry>(STORAGE_KEYS.HISTORIAL);
    if (storedHistorial) {
      setHistorial(storedHistorial);
    } else {
      setHistorial([{
        id: `log_init`,
        timestamp: new Date().toISOString(),
        tipus: "nota_manual",
        titol: "Sistema Inicialitzat",
        detall: `Catàleg carregat amb ${seedData.partidas.length} partides, ${seedData.equivalencies.length} equivalències de comptes i ${seedData.projectes.length} projectes.`,
        usuari: "Sistema Som Llar",
        comentaris: "Benvinguts al sistema de gestió i control de justificacions de Som Llar."
      }]);
    }
    setCatalogLoaded(true);
  }, []);

  // 2. Sync mode: decided once Firebase has restored (or not) the session. Mode proves never
  // touches Firestore, even if the browser also has a real Firebase session.
  useEffect(() => {
    let cancelled = false;
    const isDemo = !user || user.providerId === "demo";
    if (!db || !auth || isDemo) {
      setCloudStatus("local");
      return;
    }
    (async () => {
      try {
        await auth.authStateReady();
        if (cancelled) return;
        if (!auth.currentUser) {
          setCloudStatus("local");
          return;
        }
        const meta = await fetchSchemaMeta();
        if (cancelled) return;
        setCloudStatus(meta.version >= SCHEMA_VERSION ? "synced" : "migration_pending");
      } catch (e) {
        if (cancelled) return;
        reportSyncError(e);
        setCloudStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Who can edit. If the list can't be read the app behaves as if there was none: the Firestore
  // rules are what really refuses a write.
  useEffect(() => {
    if (cloudStatus === "checking") return;
    if (cloudStatus === "local") {
      let data: unknown = null;
      try {
        data = JSON.parse(localStorage.getItem(STORAGE_KEYS.PERMISOS) || "null");
      } catch { /* not valid: no list */ }
      setPermisos(readPermisos(data));
      return;
    }
    return subscribePermisos(
      data => setPermisos(readPermisos(data)),
      e => {
        console.warn("Permisos:", e);
        setPermisos(null);
      }
    );
  }, [cloudStatus]);

  // Controls marked with data-edicio are hidden for the accounts that can only look (globals.css)
  useEffect(() => {
    document.documentElement.toggleAttribute("data-consulta", modeConsulta);
  }, [modeConsulta]);

  const desarPermisos = async (editors: string[]): Promise<string | null> => {
    if (refuseIfReadOnly()) return "El teu compte no pot fer canvis en aquest moment.";
    const problema = validarEditors(editors, user?.email, isAllowedEmail);
    if (problema) return problema;
    const nou = { editors: Array.from(new Set(editors.map(normEmail).filter(Boolean))), actualitzat: new Date().toISOString(), usuari: currentUserEmail() };
    if (cloudRef.current) {
      try {
        await writePermisos(nou);
      } catch (e) {
        return describeFirestoreError(e);
      }
    } else {
      safeSetItem(STORAGE_KEYS.PERMISOS, nou, warnStorage);
    }
    setPermisos(nou);
    recordLog("nota_manual", "Permisos d'edició actualitzats", `${nou.editors.length} ${nou.editors.length === 1 ? "compte pot" : "comptes poden"} editar; la resta de comptes autoritzats només poden consultar.`);
    return null;
  };

  // While the migration is pending, switch to live sync as soon as someone completes it
  useEffect(() => {
    if (cloudStatus !== "migration_pending") return;
    return subscribeSchemaMeta(meta => {
      if (meta.version >= SCHEMA_VERSION) setCloudStatus("synced");
    }, reportSyncError);
  }, [cloudStatus]);

  // 3a. Local modes: despeses/imputacions of the active exercici from this browser
  useEffect(() => {
    if (cloudStatus === "checking" || cloudStatus === "synced") return;
    // After a cloud session failed, the last cloud data stays (the local copy is older)
    if (wasSyncedRef.current && loadedExercici === activeExercici) return;
    migrateLegacyExerciciKeys();
    setStoredDespeses((readLocal<Despesa>(despesesKey(activeExercici)) || []).map(stripDerived));
    setImputacions(readLocal<Imputacio>(imputacionsKey(activeExercici)) || []);
    setLoadedExercici(activeExercici);
  }, [activeExercici, cloudStatus]);

  // 3b. Live sync of the catalog and historial
  useEffect(() => {
    if (!cloudEnabled) return;
    const subscriptions = [
      subscribeBucket<Projecte>(BUCKETS.projectes, VALID.projectes, (items) => {
        setProjectes(items);
        safeSetItem(STORAGE_KEYS.PROJECTES, items);
      }, listenerFailed),
      subscribeBucket<Partida>(BUCKETS.partides, VALID.partides, (items) => {
        setPartides(items);
        safeSetItem(STORAGE_KEYS.PARTIDES, items);
      }, listenerFailed),
      subscribeBucket<Equivalencia>(BUCKETS.equivalencies, VALID.equivalencies, (items) => {
        setEquivalencies(items);
        safeSetItem(STORAGE_KEYS.EQUIVALENCIES, items);
      }, listenerFailed),
      // The historial lives in the Firestore cache (IndexedDB), not in localStorage
      subscribeBucket<LogEntry>(BUCKETS.historial, VALID.historial, (items) => setHistorial(sortHistorial(items)), listenerFailed),
    ];
    return () => subscriptions.forEach(unsubscribe => unsubscribe());
  }, [cloudEnabled]);

  // 3c. Live sync of the active exercici. Unsubscribing on change discards the previous one.
  useEffect(() => {
    if (!cloudEnabled) return;
    setLoadedExercici(null);
    // "server": data confirmed by the server; "cache": only the browser cache so far
    let despesesFrom: "none" | "cache" | "server" = "none";
    let imputacionsFrom: "none" | "cache" | "server" = "none";
    let acceptCache = false;
    const markLoaded = () => {
      const ready = (from: string) => from === "server" || (acceptCache && from === "cache");
      if (ready(despesesFrom) && ready(imputacionsFrom)) setLoadedExercici(activeExercici);
    };
    // Offline: after a few seconds work with the cached data (changes are queued and sent later)
    const offlineTimer = setTimeout(() => {
      acceptCache = true;
      markLoaded();
    }, 8000);
    const subscriptions = [
      subscribeBucket<Despesa>(BUCKETS.despeses(activeExercici), VALID.despeses, (items, fromCache) => {
        setStoredDespeses(items.map(stripDerived));
        if (despesesFrom !== "server") despesesFrom = fromCache ? "cache" : "server";
        markLoaded();
      }, listenerFailed),
      subscribeBucket<Imputacio>(BUCKETS.imputacions(activeExercici), VALID.imputacions, (items, fromCache) => {
        setImputacions(items);
        if (imputacionsFrom !== "server") imputacionsFrom = fromCache ? "cache" : "server";
        markLoaded();
      }, listenerFailed),
    ];
    return () => {
      clearTimeout(offlineTimer);
      subscriptions.forEach(unsubscribe => unsubscribe());
    };
  }, [cloudEnabled, activeExercici]);

  // 3d. Exercicis next to the active one, while a screen needs them (project reports). A failure
  // here doesn't stop the app: the report says that they are missing.
  const [altresDemanats, setAltresDemanats] = useState(false);
  const [altresExercicis, setAltresExercicis] = useState<AltresExercicis>(null);
  useEffect(() => {
    setAltresExercicis(null);
    if (!altresDemanats || cloudStatus === "checking") return;
    const anys = [activeExercici - 1, activeExercici + 1];
    if (!cloudEnabled) {
      setAltresExercicis(anys.map(exercici => {
        const imps = readLocal<Imputacio>(imputacionsKey(exercici)) || [];
        return { exercici, imputacions: imps, despeses: ambTotals((readLocal<Despesa>(despesesKey(exercici)) || []).map(stripDerived), imps) };
      }));
      return;
    }
    const rebut = new Map<string, any[]>();
    const publicar = () => {
      if (rebut.size < anys.length * 2) return;
      setAltresExercicis(anys.map(exercici => {
        const imps = rebut.get(`i${exercici}`) as Imputacio[];
        return { exercici, imputacions: imps, despeses: ambTotals((rebut.get(`d${exercici}`) as Despesa[]).map(stripDerived), imps) };
      }));
    };
    const falla = (e: any) => {
      console.warn("Altres exercicis:", e);
      setAltresExercicis("error");
    };
    const subscriptions = anys.flatMap(exercici => [
      subscribeBucket<Despesa>(BUCKETS.despeses(exercici), VALID.despeses, (items, fromCache) => {
        // An empty cache is not an empty exercici: wait for the server
        if (fromCache && items.length === 0) return;
        rebut.set(`d${exercici}`, items);
        publicar();
      }, falla),
      subscribeBucket<Imputacio>(BUCKETS.imputacions(exercici), VALID.imputacions, (items, fromCache) => {
        if (fromCache && items.length === 0) return;
        rebut.set(`i${exercici}`, items);
        publicar();
      }, falla),
    ]);
    return () => subscriptions.forEach(unsubscribe => unsubscribe());
  }, [altresDemanats, cloudStatus, cloudEnabled, activeExercici]);

  // Nothing is shown (and no action can run) until the data of the active exercici is loaded:
  // acting on stale data would overwrite newer changes.
  const isLoading = !catalogLoaded || cloudStatus === "checking" || loadedExercici !== activeExercici;

  // After the first load the screen is never unmounted again: later loads (exercici switch)
  // are shown as an overlay
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  useEffect(() => {
    if (!isLoading) setHasLoadedOnce(true);
  }, [isLoading]);

  const loadingScreen = (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-100 p-4">
      <div className="flex flex-col items-center space-y-4">
        <div className="h-12 w-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-bold text-xl shadow-lg animate-pulse">
          SL
        </div>
        <p className="text-slate-600 text-sm font-medium animate-pulse">
          Carregant les dades de l&apos;exercici {activeExercici}...
        </p>
      </div>
    </div>
  );

  /**
   * Saves new versions of one or more lists in a single step: state, localStorage (only when
   * there's no cloud sync) and, in Firestore, only the items/fields that differ from what this
   * user was looking at. Items another user added or changed in the meantime are left untouched.
   */
  const commit = (next: {
    despeses?: Despesa[];
    imputacions?: Imputacio[];
    projectes?: Projecte[];
    partides?: Partida[];
    equivalencies?: Equivalencia[];
  }) => {
    if (refuseIfReadOnly() || loadedExercici !== activeExercici) {
      markRefused();
      return;
    }
    if (commitSeq.current !== seqAtRender) {
      console.warn("commit refusat: hi ha un canvi anterior pendent de reflectir-se a la pantalla");
      markRefused();
      return;
    }
    // The only write path of the imputations: nothing changes the amounts of a submitted project
    const presentats = next.imputacions ? presentatsAfectats(imputacions, next.imputacions, idsPresentats(projectes)) : [];
    if (presentats.length > 0) {
      const codis = presentats.map(id => projectes.find(p => p.id === id)?.codi || id).join(", ");
      alert(
        `No s'ha desat cap canvi: la justificació de ${codis} ja està presentada i els seus imports no es poden modificar.\n\nSi cal corregir-la, desmarca abans «Justificació presentada» a la pantalla d'Informes.`
      );
      markRefused();
      return;
    }
    commitSeq.current++;
    const changes: BucketChanges[] = [];
    const local = !cloudRef.current;

    if (next.despeses) {
      const updated = next.despeses.map(d => storedOf.get(d) ?? stripDerived(d));
      changes.push({ bucket: BUCKETS.despeses(activeExercici), changes: diffItems(storedDespeses, updated, KEYS.despeses), key: KEYS.despeses });
      setStoredDespeses(updated);
      if (local) safeSetItem(despesesKey(activeExercici), updated, warnStorage);
    }
    if (next.imputacions) {
      changes.push({ bucket: BUCKETS.imputacions(activeExercici), changes: diffItems(imputacions, next.imputacions, KEYS.imputacions), key: KEYS.imputacions });
      setImputacions(next.imputacions);
      if (local) safeSetItem(imputacionsKey(activeExercici), next.imputacions, warnStorage);
    }
    if (next.projectes) {
      changes.push({ bucket: BUCKETS.projectes, changes: diffItems(projectes, next.projectes, KEYS.projectes), key: KEYS.projectes });
      setProjectes(next.projectes);
      safeSetItem(STORAGE_KEYS.PROJECTES, next.projectes, warnStorage);
    }
    if (next.partides) {
      changes.push({ bucket: BUCKETS.partides, changes: diffItems(partides, next.partides, KEYS.partides), key: KEYS.partides });
      setPartides(next.partides);
      safeSetItem(STORAGE_KEYS.PARTIDES, next.partides, warnStorage);
    }
    if (next.equivalencies) {
      changes.push({ bucket: BUCKETS.equivalencies, changes: diffItems(equivalencies, next.equivalencies, KEYS.equivalencies), key: KEYS.equivalencies });
      setEquivalencies(next.equivalencies);
      safeSetItem(STORAGE_KEYS.EQUIVALENCIES, next.equivalencies, warnStorage);
    }

    if (local) return;
    const pending = changes.filter(c => hasChanges(c.changes));
    if (pending.length > 0) writeChanges(pending).catch(reportSyncError);
  };

  const currentUserEmail = () => auth?.currentUser?.email || "Usuari no autenticat (mode proves)";

  // Historial entries are only added (or removed one by one): written individually
  const commitHistorial = (updated: LogEntry[]) => {
    if (refuseIfReadOnly()) return;
    const base = historialRef.current;
    historialRef.current = updated;
    setHistorial(updated);
    if (!cloudRef.current) {
      safeSetItem(STORAGE_KEYS.HISTORIAL, updated, warnStorage);
      return;
    }
    const changes = diffItems(base, updated, KEYS.historial);
    if (hasChanges(changes)) {
      writeChanges([{ bucket: BUCKETS.historial, changes, key: KEYS.historial }]).catch(reportSyncError);
    }
  };

  const recordLog = (
    tipus: LogEntry["tipus"],
    titol: string,
    detall: string,
    extra?: { despesa_id?: string; projecte_id?: string; comentaris?: string }
  ) => {
    if (refusedRef.current) return;
    const newEntry: LogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      tipus,
      titol,
      detall,
      usuari: currentUserEmail(),
      ...extra,
    };
    commitHistorial([newEntry, ...historialRef.current]);
  };

  // Migration from schema v1 (one document per list) or v2 (one document per item) to v3
  const prepareMigration = async (): Promise<MigrationPlan> => {
    const meta = await fetchSchemaMeta();
    if (meta.version >= SCHEMA_VERSION) {
      throw new Error("Les dades ja estan migrades al format actual. Recarrega la pàgina.");
    }
    const v1 = await fetchV1Buckets();
    const v2 = meta.version === 2 ? await fetchV2Buckets(meta.buckets) : new Map<string, any[]>();
    // In v2 the per-item collections were the live copy (even if emptied on purpose)
    const remoteOf = <T,>(bucket: string): T[] | null => {
      if (v2.has(bucket)) return v2.get(bucket) as T[];
      return (v1.get(bucket) as T[] | undefined) || null;
    };

    const exercicis = new Set<number>();
    for (const bucket of [...v1.keys(), ...v2.keys()]) {
      const m = /^(?:despeses|imputacions)_(\d{4})$/.exec(bucket);
      if (m) exercicis.add(Number(m[1]));
    }
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const m = /^somllar_(?:despeses|imputacions)_(\d{4})_v1$/.exec(localStorage.key(i) || "");
        if (m) exercicis.add(Number(m[1]));
      }
    } catch { /* localStorage unavailable */ }

    const plan: MigrationBucketPlan[] = [];
    /** One copy, never a union (a union would bring back items deleted in the other copy). */
    const pick = <T,>(bucket: string, label: string, local: T[] | null, key: (item: T) => string, preferRemote: boolean, fallback?: T[]) => {
      const remote = remoteOf<T>(bucket);
      // pickMigrationSource prefers its second argument
      const chosen = preferRemote ? pickMigrationSource(local, remote) : pickMigrationSource(remote, local);
      let items = chosen.items;
      const fromRemote = items === remote;
      let preferencia: MigrationBucketPlan["preferencia"] = items.length === 0 ? "cap" : fromRemote ? "núvol" : "aquest navegador";
      if (items.length === 0 && fallback) {
        items = fallback;
        preferencia = "cap";
      }
      const other = fromRemote ? local : remote;
      const entry: MigrationBucketPlan = {
        bucket,
        label,
        remoteCount: remote?.length || 0,
        localCount: local?.length || 0,
        resultCount: items.length,
        descartats: countMissing(items, other, key),
        preferencia,
        items,
        key: key as (item: any) => string,
      };
      plan.push(entry);
      return entry;
    };

    // Catalog: the cloud copy was the shared one
    pick<Projecte>(BUCKETS.projectes, "Projectes", readLocal(STORAGE_KEYS.PROJECTES), KEYS.projectes, true, seedData.projectes as Projecte[]);
    pick<Partida>(BUCKETS.partides, "Partides", readLocal(STORAGE_KEYS.PARTIDES), KEYS.partides, true, seedData.partidas as Partida[]);
    pick<Equivalencia>(BUCKETS.equivalencies, "Equivalències", readLocal(STORAGE_KEYS.EQUIVALENCIES), KEYS.equivalencies, true, seedData.equivalencies as Equivalencia[]);

    // Historial only grows: the union of both copies loses nothing
    const remoteHist = remoteOf<LogEntry>(BUCKETS.historial) || [];
    const localHist = readLocal<LogEntry>(STORAGE_KEYS.HISTORIAL) || [];
    const histMap = new Map<string, LogEntry>();
    [...remoteHist, ...localHist].forEach(l => histMap.set(l.id, l));
    plan.push({
      bucket: BUCKETS.historial,
      label: "Historial",
      remoteCount: remoteHist.length,
      localCount: localHist.length,
      resultCount: histMap.size,
      descartats: 0,
      preferencia: "unió",
      items: Array.from(histMap.values()),
      key: KEYS.historial as (item: any) => string,
    });

    // Despeses: v1 never managed to store them (> 1 MiB), so with v1 this browser's copy is used;
    // with v2 the cloud was the live copy.
    const remoteFirst = meta.version === 2;
    for (const ex of Array.from(exercicis).sort()) {
      const desp = pick<Despesa>(BUCKETS.despeses(ex), `Despeses ${ex}`, readLocal(despesesKey(ex)), KEYS.despeses, remoteFirst);
      desp.items = (desp.items as Despesa[]).map(stripDerived);
      const imps = pick<Imputacio>(BUCKETS.imputacions(ex), `Imputacions ${ex}`, readLocal(imputacionsKey(ex)), KEYS.imputacions, remoteFirst);
      // Imputacions of despeses that don't exist are not migrated
      const ids = new Set((desp.items as StoredDespesa[]).map(d => d.id));
      const valid = (imps.items as Imputacio[]).filter(i => ids.has(i.despesa_id));
      imps.descartats += imps.items.length - valid.length;
      imps.items = valid;
      imps.resultCount = valid.length;
    }

    return { fromVersion: meta.version, buckets: plan };
  };

  const runMigration = async (plan: MigrationPlan) => {
    if (!auth?.currentUser) {
      throw new Error("Cal haver iniciat sessió amb Google per migrar les dades.");
    }
    // Someone may have migrated in the meantime (e.g. from another tab)
    const meta = await fetchSchemaMeta();
    if (meta.version >= SCHEMA_VERSION) {
      setCloudStatus("synced");
      throw new Error("Una altra persona ja ha completat la migració. Ara es mostren les dades del núvol.");
    }
    if (meta.version !== plan.fromVersion) {
      throw new Error("Les dades del núvol han canviat des que es va preparar la migració. Torna-la a preparar.");
    }
    const migrator = auth.currentUser.email || auth.currentUser.uid;
    await acquireMigrationLock(migrator);
    await writeMigration(
      plan.buckets.map(b => ({ bucket: b.bucket, items: b.items, key: b.key })),
      migrator,
      plan.fromVersion
    );
    setSyncError(null);
    setCloudStatus("synced");
  };

  // Import A3 File
  const importA3File = async (fileBuffer: ArrayBuffer, preferredSheet?: string, extraSheets: string[] = [], fileName?: string): Promise<ImportSummary> => {
    if (readOnlyRef.current) {
      throw new Error(
        modeConsulta
          ? "El teu compte és només de consulta: no pot importar fitxers."
          : cloudStatus === "migration_pending"
          ? "Cal fer la migració de les dades («Revisar i migrar») abans de poder importar."
          : "No hi ha connexió amb el núvol: no es pot importar fins que es resolgui."
      );
    }
    // Stored despeses with a misspelt partida are matched with the catalog spelling the parser now uses
    // Compared with A3 as it was: corrections and cents adjustments made in the app are not A3 changes
    const existingCanonical = despeses.map(d0 => {
      const d = d0.correccio || d0.ajust_a3 ? despesaSegonsA3(d0) : d0;
      const partida_id = canonicalPartidaId(d.partida_id, partides);
      return partida_id === d.partida_id ? d : { ...d, partida_id };
    });
    const parsed = parseA3Excel(fileBuffer, equivalencies, existingCanonical, preferredSheet, extraSheets, partides);

    // Only invoices of the active exercici are imported: the others would end up in this
    // exercici's bucket (and be duplicated when imported again under their own exercici)
    const existingMap = new Map<string, Despesa>();
    despeses.forEach(d => existingMap.set(d.id, d));
    const { kept, skipped } = splitByExercici(parsed.despeses, activeExercici);
    const summary: ImportSummary = {
      ...parsed,
      despeses: kept,
      facturesNoves: kept.filter(d => !existingMap.has(d.id)).length,
      facturesExistents: kept.filter(d => existingMap.has(d.id)).length,
      facturesModificades: kept.filter(d => existingMap.has(d.id) && d.modificat_a3).length,
      senseCorrespondencia: kept.filter(d => d.partida_id === "SENSE_CORRESPONDENCIA").length,
      ignoradesAltreExercici: skipped.length,
    };

    // Merge new parsed despeses with existing

    const updatedList: Despesa[] = [];
    const changedTotals = new Map<string, number>();
    const ara = new Date().toISOString();
    let facturesModificades = 0;
    // Mismatches of the uploaded data, before the adjustments made in the app are applied again
    const desquadresNous = findDesquadresDocument(summary.despeses);
    for (const parsed of summary.despeses) {
      const prev = existingMap.get(parsed.id);
      // A cents adjustment made in the app stays while A3 still has the same mismatch
      const ajust = prev?.ajust_a3;
      const ajustat = ajust && desquadresNous.get(parsed.id)?.diferencia === Math.round(-ajust * 100) / 100 ? aplicarAjustA3(parsed, ajust) : parsed;
      // Corrections made by hand in the app win over A3; if A3 changed a corrected field, flag it for review
      const d = prev?.correccio ? reaplicarCorreccio(ajustat, prev.correccio).despesa : ajustat;
      if (prev) {
        // Every value A3 changed (amounts, pis, proveïdor, dates, account, concept) stays until reviewed
        const nous = detectarCanvisA3(despesaSegonsA3(prev), parsed, ara);
        if (nous.length > 0) facturesModificades++;
        const canvis_a3 = acumularCanvisA3(prev.canvis_a3?.filter(c => c.camp !== CAMP_DESAPAREGUDA), nous);
        // Flagged by an earlier version, which didn't keep the detail
        const senseDetall = Boolean(prev.modificat_a3) && !prev.canvis_a3;
        // Imputations are amounts of the cost total: recalculate them when it changes
        if (Math.abs(importImputable(prev) - importImputable(d)) > 0.005) {
          changedTotals.set(d.id, importImputable(d));
        }
        updatedList.push({
          ...d,
          // A partida assigned manually (or by account mapping) wins over the one resolved from A3
          partida_id: prev.partida_id && prev.partida_id !== "SENSE_CORRESPONDENCIA" ? canonicalPartidaId(prev.partida_id, partides) : d.partida_id,
          modificat_a3: senseDetall || canvis_a3.length > 0,
          ...(canvis_a3.length > 0 ? { canvis_a3 } : {}),
          // Marked in the app, not in A3: kept (as a %, so the € follow a new cost)
          ...(prev.no_subvencionable ? { no_subvencionable: prev.no_subvencionable } : {}),
          // Kept: it only counts while the billed period read from A3 is the same
          ...(prev.periode_facturat_revisat ? { periode_facturat_revisat: prev.periode_facturat_revisat } : {}),
        });
        existingMap.delete(d.id);
      } else {
        updatedList.push(d);
      }
    }

    // Orphans: despeses of a reimported document that A3 no longer has (corrected invoice or a
    // different split by partida). Kept they would count twice: removed when nothing is imputed,
    // otherwise kept and flagged so someone moves the imputation before deleting them.
    // Payroll stored by earlier versions is removed the same way (personal data).
    const orfes = new Set(parsed.despesesOrfes || []);
    const personals = new Set(parsed.despesesPersonals || []);
    const imputedIds = new Set(imputacions.map(imp => imp.despesa_id));
    let orfesEliminades = 0;
    let orfesAmbImputacions = 0;
    let personalsEliminades = 0;
    for (const remaining of existingMap.values()) {
      if (personals.has(remaining.id) && !imputedIds.has(remaining.id)) {
        personalsEliminades++;
      } else if (!orfes.has(remaining.id)) {
        updatedList.push(remaining);
      } else if (imputedIds.has(remaining.id)) {
        orfesAmbImputacions++;
        updatedList.push({
          ...remaining,
          modificat_a3: true,
          canvis_a3: [
            ...(remaining.canvis_a3 || []).filter(c => c.camp !== CAMP_DESAPAREGUDA),
            { camp: CAMP_DESAPAREGUDA, abans: "Hi era", ara: "Ja no hi és", data: ara },
          ],
        });
      } else {
        orfesEliminades++;
      }
    }
    summary.facturesModificades = facturesModificades;
    summary.orfesEliminades = orfesEliminades;
    summary.orfesAmbImputacions = orfesAmbImputacions;
    summary.personalsEliminades = personalsEliminades;
    // Reported by document number (no personal data); nothing is changed automatically
    const desaparegudes = (parsed.despesesDesaparegudes || [])
      .map(id => despeses.find(d => d.id === id))
      .filter((d): d is Despesa => !!d);
    const docsDesapareguts = Array.from(new Set(desaparegudes.map(d => d.ndoc_a3)));
    summary.docsDesapareguts = docsDesapareguts;

    // If A3 changed an invoice total, keep the percentages and recalculate the amounts, except
    // those of the submitted projects: they stay as submitted and the difference is reported
    const presentats = idsPresentats(projectes);
    const updatedImputacions = recalcImputacionsForTotals(imputacions, changedTotals, ara, presentats);
    const congelades = imputacions.filter(
      i => presentats.has(i.projecte_id) && changedTotals.has(i.despesa_id) && importActualitzat(i, { cost_total: changedTotals.get(i.despesa_id)! }) !== null
    );
    summary.imputacionsPresentades = congelades.length;
    summary.projectesPresentatsAfectats = Array.from(new Set(congelades.map(i => projectes.find(p => p.id === i.projecte_id)?.codi || i.projecte_id)));

    commit({ despeses: updatedList, imputacions: updatedImputacions });

    const nAltres = skipped.length;
    recordLog(
      "importacio_a3",
      `Volcat d'Excel d'A3 Processat (exercici ${activeExercici})`,
      `${fileName ? `Fitxer: ${fileName}${preferredSheet ? ` (full ${[preferredSheet, ...extraSheets].join(", ")})` : ""}. ` : ""}S'han processat ${summary.totalFilesLlegides} línies d'apunts. ${summary.facturesNoves} factures noves, ${summary.facturesExistents} ja existents (${summary.facturesModificades} amb canvis a l'A3, ${changedTotals.size} amb el cost canviat i els imports imputats recalculats) i ${summary.senseCorrespondencia} pendents de correspondència.${orfesEliminades > 0 ? ` S'han eliminat ${orfesEliminades} despeses sense imputacions que l'A3 ja no té (factura corregida o document repartit d'una altra manera).` : ""}${orfesAmbImputacions > 0 ? ` Atenció: ${orfesAmbImputacions} despeses que l'A3 ja no té tenen imputacions i s'han marcat com a modificades per revisar-les.` : ""}${congelades.length > 0 ? ` Atenció: ${congelades.length} imputacions de projectes amb la justificació presentada (${summary.projectesPresentatsAfectats.join(", ")}) mantenen l'import presentat encara que el cost de la factura ha canviat.` : ""}${nAltres > 0 ? ` Atenció: ${nAltres} factures tenen data d'un altre exercici i no s'han importat.` : ""}${summary.fullsAfegits?.length ? ` Fulls afegits: ${summary.fullsAfegits.join(", ")}.` : ""}${summary.liniesPersonalExcloses ? ` ${summary.liniesPersonalExcloses} línies de nòmines sense equivalència no s'han importat.` : ""}${personalsEliminades > 0 ? ` S'han eliminat ${personalsEliminades} despeses de nòmines desades per versions anteriors.` : ""}${docsDesapareguts.length > 0 ? ` Atenció: ${docsDesapareguts.length} documents existents dins del rang d'apunts del fitxer ja no hi apareixen (esborrats o renumerats a l'A3?): ${docsDesapareguts.slice(0, 30).join(", ")}${docsDesapareguts.length > 30 ? "…" : ""}.` : ""}`
    );

    return summary;
  };

  // Save / Update Imputacions for a single Despesa
  const saveImputacions = (
    despesaId: string,
    allocations: { projecte_id: string; percentatge: number; import: number; observacions?: string }[],
    comentariGlobal?: string,
    noSubvencionable?: { percentatge: number; motiu?: string },
    periodeFacturatRevisat?: { desde: string; fins: string }
  ): boolean => {
    const currentDespesa = despeses.find(d => d.id === despesaId);
    const otherImputacions = imputacions.filter(imp => imp.despesa_id !== despesaId);
    const newImps = conservarRevisions(imputacions, buildImputacions(despesaId, currentDespesa ? importImputable(currentDespesa) : undefined, allocations, {
      now: new Date().toISOString(),
      usuari: currentUserEmail(),
    }, idsPresentats(projectes)));

    // Not eligible share: only rewritten when it changes, so its date and author stay meaningful
    const nsAbans = currentDespesa?.no_subvencionable;
    const nsPct = noSubvencionable ? round2(Math.max(0, noSubvencionable.percentatge || 0)) : nsAbans?.percentatge || 0;
    const nsMotiu = noSubvencionable ? noSubvencionable.motiu?.trim() || undefined : nsAbans?.motiu;
    const canviaNs = Boolean(noSubvencionable) && (nsPct !== (nsAbans?.percentatge || 0) || nsMotiu !== nsAbans?.motiu);
    // Saving the dialog that showed a billed-period suggestion is reviewing it (accepted or changed)
    const pfAbans = currentDespesa?.periode_facturat_revisat;
    const revisaPf = Boolean(periodeFacturatRevisat) && (pfAbans?.desde !== periodeFacturatRevisat!.desde || pfAbans?.fins !== periodeFacturatRevisat!.fins);
    const ambPf = (d: Despesa): Despesa =>
      revisaPf ? { ...d, periode_facturat_revisat: { ...periodeFacturatRevisat!, data: new Date().toISOString(), usuari: currentUserEmail() } } : d;
    const ambNs = (d0: Despesa): Despesa => {
      const d = ambPf(d0);
      if (!canviaNs) return d;
      const { no_subvencionable: _abans, ...rest } = d;
      return nsPct > 0
        ? { ...rest, no_subvencionable: { percentatge: nsPct, ...(nsMotiu ? { motiu: nsMotiu } : {}), data: new Date().toISOString(), usuari: currentUserEmail() } } as Despesa
        : rest as Despesa;
    };

    // The dialog shows what A3 changed: saving the imputation is reviewing it
    const despesesUpdate = currentDespesa?.modificat_a3 || canviaNs || revisaPf
      ? despeses.map(d => (d.id === despesaId ? ambNs(d.modificat_a3 ? marcarRevisada(d) : d) : d))
      : undefined;

    commit({ imputacions: [...otherImputacions, ...newImps], despeses: despesesUpdate });
    if (refusedRef.current) return false;

    const allocSummary = newImps.map(i => `${i.projecte_id} (${round2(i.percentatge)}%, ${i.import.toFixed(2)}€)`).join(", ") || "Sense projectes (0%)";
    const nsText = nsPct > 0 && currentDespesa
      ? ` | No subvencionable: ${nsPct}% (${importNoSubvencionable({ ...currentDespesa, percentatge_total: round2(newImps.reduce((a, i) => a + i.percentatge, 0)), import_total: round2(newImps.reduce((a, i) => a + i.import, 0)), no_subvencionable: { percentatge: nsPct } }).toFixed(2)}€)${nsMotiu ? `, motiu: ${nsMotiu}` : ""}`
      : canviaNs ? " | No subvencionable: eliminat" : "";
    const pfText = revisaPf ? ` | Període facturat revisat: ${formatDateCa(periodeFacturatRevisat!.desde)} a ${formatDateCa(periodeFacturatRevisat!.fins)}` : "";
    recordLog(
      "imputacio",
      `Imputació de Factura: ${currentDespesa?.ndoc_a3 || despesaId}`,
      `Proveïdor: ${currentDespesa?.proveidor || "-"} | Cost total: ${currentDespesa ? importImputable(currentDespesa).toFixed(2) : "-"}€ | Repartiment: ${allocSummary}${nsText}${pfText}`,
      { despesa_id: despesaId, comentaris: comentariGlobal }
    );
    return true;
  };

  const marcarCanvisRevisats = (despesaIds: string[], comentari?: string): number => {
    const idSet = new Set(despesaIds);
    const afectades = despeses.filter(d => idSet.has(d.id) && d.modificat_a3);
    if (afectades.length === 0) return 0;
    commit({ despeses: despeses.map(d => (idSet.has(d.id) && d.modificat_a3 ? marcarRevisada(d) : d)) });
    if (refusedRef.current) return 0;
    const detall = afectades.slice(0, 30).map(d => `${d.ndoc_a3}${d.canvis_a3?.length ? ` (${resumCanvisA3(d.canvis_a3).join("; ")})` : ""}`).join(" · ");
    recordLog(
      "nota_manual",
      afectades.length === 1 ? `Canvis de l'A3 revisats: ${afectades[0].ndoc_a3}` : `Canvis de l'A3 revisats (${afectades.length} factures)`,
      `${detall}${afectades.length > 30 ? ` · i ${afectades.length - 30} més` : ""}`,
      { comentaris: comentari || undefined, ...(afectades.length === 1 ? { despesa_id: afectades[0].id } : {}) }
    );
    return afectades.length;
  };

  const setJustificacioPresentada = (projecteId: string, presentada: boolean, comentari?: string): boolean => {
    const projecte = projectes.find(p => p.id === projecteId);
    if (!projecte || Boolean(projecte.justificacio_presentada) === presentada) return false;
    commit({
      projectes: projectes.map(p => {
        if (p.id !== projecteId) return p;
        const { justificacio_presentada: _abans, ...rest } = p;
        return presentada ? { ...rest, justificacio_presentada: { data: new Date().toISOString(), usuari: currentUserEmail() } } : rest;
      }),
    });
    if (refusedRef.current) return false;
    const imps = imputacions.filter(i => i.projecte_id === projecteId);
    recordLog(
      "projecte",
      presentada ? `Justificació presentada: ${projecte.codi}` : `Justificació desmarcada com a presentada: ${projecte.codi}`,
      `${presentada ? "Els imports imputats queden bloquejats." : "Els imports imputats es tornen a poder modificar."} Imputat a l'exercici ${activeExercici}: ${round2(imps.reduce((s, i) => s + i.import, 0)).toFixed(2)} € en ${imps.length} imputacions.`,
      { projecte_id: projecteId, comentaris: comentari || undefined }
    );
    return true;
  };

  const revisarForaPeriode = (items: { imputacio_id: string; exercici: number }[], projecteId: string, revisat: boolean): boolean => {
    const projecte = projectes.find(p => p.id === projecteId);
    if (!projecte || items.length === 0) return false;
    const ids = (exercici: number) => new Set(items.filter(i => i.exercici === exercici).map(i => i.imputacio_id));
    const marcar = (list: Imputacio[], desps: Despesa[], quins: Set<string>) =>
      list.map(i => {
        if (!quins.has(i.id)) return i;
        const { fora_periode_revisat: _abans, ...rest } = i;
        if (!revisat) return rest;
        const data_emissio = desps.find(d => d.id === i.despesa_id)?.data_emissio || "";
        return { ...rest, fora_periode_revisat: { data: new Date().toISOString(), usuari: currentUserEmail(), data_emissio, dates_text: projecte.dates_text } };
      });

    // Invoices of another exercici are in their own list, which is not the one commit writes
    const altres = Array.isArray(altresExercicis) ? altresExercicis.filter(a => ids(a.exercici).size > 0) : [];
    const actius = ids(activeExercici);
    if (actius.size > 0) commit({ imputacions: marcar(imputacions, despeses, actius) });
    else if (refuseIfReadOnly()) return false;
    if (refusedRef.current) return false;
    if (altres.length > 0) {
      const nous = altres.map(a => ({ ...a, imputacions: marcar(a.imputacions, a.despeses, ids(a.exercici)) }));
      if (cloudRef.current) {
        writeChanges(nous.map((n, k) => ({
          bucket: BUCKETS.imputacions(n.exercici),
          changes: diffItems(altres[k].imputacions, n.imputacions, KEYS.imputacions),
          key: KEYS.imputacions,
        }))).catch(reportSyncError);
      } else {
        nous.forEach(n => safeSetItem(imputacionsKey(n.exercici), n.imputacions, warnStorage));
      }
      setAltresExercicis(prev => (Array.isArray(prev) ? prev.map(a => nous.find(n => n.exercici === a.exercici) || a) : prev));
    }
    recordLog(
      "imputacio",
      `${revisat ? "Fora de període revisat" : "Revisió de fora de període desfeta"}: ${projecte.codi} (${items.length} ${items.length === 1 ? "factura" : "factures"})`,
      `Període del projecte: ${projecte.dates_text || "-"}. Imputacions: ${items.slice(0, 30).map(i => i.imputacio_id.replace(`_${projecteId}`, "")).join(", ")}${items.length > 30 ? "…" : ""}.`,
      { projecte_id: projecteId }
    );
    return true;
  };

  // Bulk Actions
  const bulkAssignPartida = (despesaIds: string[], partidaId: string, comentaris?: string) => {
    if (despesaIds.length === 0) return;
    const idSet = new Set(despesaIds);
    commit({ despeses: despeses.map(d => (idSet.has(d.id) ? { ...d, partida_id: partidaId } : d)) });

    recordLog(
      "nota_manual",
      `Assignació Massiva de Partida: ${partidaId} (${despesaIds.length} factures)`,
      `S'ha assignat la partida ${partidaId} a ${despesaIds.length} factures seleccionades.`,
      { comentaris }
    );
  };

  const unificarPartides = (): number => {
    const aliases = findPartidaAliases(despeses, partides);
    if (aliases.length === 0) return 0;
    const to = new Map(aliases.map(a => [a.from, a.to]));
    const total = aliases.reduce((s, a) => s + a.despeses, 0);
    commit({ despeses: despeses.map(d => (to.has(d.partida_id) ? { ...d, partida_id: to.get(d.partida_id)! } : d)) });
    // Read-only or a pending change: nothing was saved
    if (refusedRef.current) return 0;
    recordLog(
      "partida",
      `Partides unificades (${total} factures)`,
      aliases.map(a => `${a.from} → ${a.to}: ${a.despeses} factures`).join("; ")
    );
    return total;
  };

  const bulkImputar = (
    despesaIds: string[],
    allocations: { projecte_id: string; percentatge: number }[],
    comentaris?: string,
    mode: ModeImputacioBloc = "substituir"
  ): { canviades: number; excedides: number } => {
    if (despesaIds.length === 0) return { canviades: 0, excedides: 0 };
    if (mode === "afegir") return afegirEnBloc(despesaIds, allocations, comentaris);
    const idSet = new Set(despesaIds);

    const preservedImputacions = imputacions.filter(imp => !idSet.has(imp.despesa_id));
    const { imputacions: senseRevisions, validAllocations } = buildBulkImputacions(
      despeses.filter(d => idSet.has(d.id)),
      allocations,
      comentaris || "",
      { now: new Date().toISOString(), usuari: currentUserEmail() }
    );

    // The A3 changes stay pending: in bulk nobody has seen them (see Canvis de l'A3)
    commit({ imputacions: [...preservedImputacions, ...conservarRevisions(imputacions, senseRevisions)] });

    const allocDesc = validAllocations.map(a => `${a.projecte_id} (${a.percentatge}%)`).join(", ") || "Sense projectes (0%)";
    recordLog(
      "imputacio",
      `Imputació Massiva a Projectes (${despesaIds.length} factures)`,
      `Repartiment aplicat a ${despesaIds.length} factures (substitueix les imputacions prèvies): ${allocDesc}`,
      { comentaris }
    );
    return { canviades: refusedRef.current ? 0 : despesaIds.length, excedides: 0 };
  };

  const afegirEnBloc = (
    despesaIds: string[],
    allocations: { projecte_id: string; percentatge: number }[],
    comentaris?: string
  ): { canviades: number; excedides: number } => {
    const idSet = new Set(despesaIds);
    const { imputacions: newImps, afegides, excedides } = afegirImputacionsEnBloc(
      despeses.filter(d => idSet.has(d.id)),
      imputacions.filter(imp => idSet.has(imp.despesa_id)),
      allocations,
      comentaris || "",
      { now: new Date().toISOString(), usuari: currentUserEmail() },
      idsPresentats(projectes)
    );
    if (afegides.length === 0) return { canviades: 0, excedides: excedides.length };
    const changed = new Set(afegides);
    commit({ imputacions: [...imputacions.filter(imp => !changed.has(imp.despesa_id)), ...conservarRevisions(imputacions, newImps)] });
    if (refusedRef.current) return { canviades: 0, excedides: excedides.length };

    const allocDesc = allocations.filter(a => a.projecte_id && a.percentatge > 0).map(a => `${a.projecte_id} (${a.percentatge}%)`).join(", ");
    recordLog(
      "imputacio",
      `Imputació Massiva a Projectes (${afegides.length} factures, afegint)`,
      `Afegit a les imputacions que ja tenien ${afegides.length} factures: ${allocDesc}.${excedides.length ? ` ${excedides.length} factures no s'han modificat perquè superarien el 100%.` : ""}`,
      { comentaris }
    );
    return { canviades: afegides.length, excedides: excedides.length };
  };

  /**
   * Imputations read from a working Excel: replaces the imputations of every invoice in `canvis`
   * (one write and one history entry for the whole import).
   */
  const importImputacionsTreball = (
    canvis: { despesa_id: string; allocations: { projecte_id: string; percentatge: number; import: number }[] }[],
    resum: { fitxer: string; sobreescrites: number; noves: number; avisos: string }
  ): number => {
    if (canvis.length === 0) return 0;
    const idSet = new Set(canvis.map(c => c.despesa_id));
    const despesaById = new Map(despeses.map(d => [d.id, d]));
    const meta = { now: new Date().toISOString(), usuari: currentUserEmail() };
    const newImps = canvis.flatMap(c => {
      const d = despesaById.get(c.despesa_id);
      return buildImputacions(
        c.despesa_id,
        d ? importImputable(d) : undefined,
        c.allocations.map(a => ({ ...a, observacions: `Importat de ${resum.fitxer}` })),
        meta,
        idsPresentats(projectes)
      );
    });
    commit({ imputacions: [...imputacions.filter(imp => !idSet.has(imp.despesa_id)), ...conservarRevisions(imputacions, newImps)] });
    // Read-only, another exercici loaded or a pending change: nothing was saved
    if (refusedRef.current) return 0;

    recordLog(
      "imputacio",
      `Importació d'Imputacions des d'Excel (${canvis.length} factures)`,
      `Fitxer: ${resum.fitxer}. ${resum.noves} factures sense imputació prèvia i ${resum.sobreescrites} amb imputacions substituïdes; ${newImps.length} imputacions a projectes.${resum.avisos ? ` ${resum.avisos}` : ""}`
    );
    return canvis.length;
  };

  /** Saves a despesa changed by hand, recalculating its imputed amounts if the cost total changed */
  const desarDespesaCorregida = (prev: Despesa, next: Despesa, titol: string, detall: string, motiu?: string): boolean => {
    const changedTotals = new Map<string, number>();
    if (Math.abs(importImputable(prev) - importImputable(next)) > 0.005) changedTotals.set(next.id, importImputable(next));
    commit({
      despeses: despeses.map(d => (d.id === next.id ? next : d)),
      imputacions: recalcImputacionsForTotals(imputacions, changedTotals, new Date().toISOString()),
    });
    if (refusedRef.current) return false;
    recordLog("imputacio", titol, `${detall}${changedTotals.size ? " Els imports imputats s'han recalculat amb el nou cost total." : ""}`, { despesa_id: next.id, comentaris: motiu });
    return true;
  };

  const corregirDespesaAction = (despesaId: string, valors: Partial<Record<CampCorregible, string | number>>, motiu: string): boolean => {
    const prev = despeses.find(d => d.id === despesaId);
    if (!prev) return false;
    const next = corregirDespesa(prev, valors, { usuari: currentUserEmail(), data: new Date().toISOString(), motiu: motiu.trim() || undefined });
    const abans = new Set(resumCorreccio(prev.correccio));
    const canvis = resumCorreccio(next.correccio).filter(t => !abans.has(t));
    return desarDespesaCorregida(
      prev,
      next,
      `Correcció manual de despesa: ${prev.ndoc_a3}`,
      `Proveïdor: ${prev.proveidor || "-"}. ${canvis.length ? `Canvis: ${canvis.join("; ")}.` : "Camps tornats al valor d'A3."} Cost total: ${prev.cost_total.toFixed(2)} € → ${next.cost_total.toFixed(2)} €.`,
      motiu.trim() || undefined
    );
  };

  const desferCorreccioDespesa = (despesaId: string): boolean => {
    const prev = despeses.find(d => d.id === despesaId);
    if (!prev?.correccio) return false;
    const next = desferCorreccio(prev);
    return desarDespesaCorregida(
      prev,
      next,
      `Correcció desfeta: ${prev.ndoc_a3}`,
      `S'han recuperat els valors d'A3 (${resumCorreccio(prev.correccio).join("; ")}).`
    );
  };

  const quadrarDesquadresA3 = (despesaIds: string[]): number => {
    const ajustos = planAjustosA3(despeses, despesaIds);
    if (ajustos.size === 0) return 0;
    const changedTotals = new Map<string, number>();
    const nextDespeses = despeses.map(d => {
      const ajust = ajustos.get(d.id);
      if (ajust === undefined) return d;
      const next = aplicarAjustA3(d, ajust);
      changedTotals.set(d.id, importImputable(next));
      return next;
    });
    const nextImputacions = recalcImputacionsForTotals(imputacions, changedTotals, new Date().toISOString());
    commit({ despeses: nextDespeses, imputacions: nextImputacions });
    if (refusedRef.current) return 0;
    const byId = new Map(despeses.map(d => [d.id, d]));
    const detall = Array.from(ajustos.entries())
      .map(([id, a]) => `${byId.get(id)?.ndoc_a3 || id} (${a > 0 ? "+" : ""}${a.toFixed(2)} €)`)
      .join(", ");
    recordLog(
      "imputacio",
      `Desquadres A3 quadrats (${ajustos.size} documents)`,
      `S'ha sumat la diferència de cèntims a l'IVA de la línia amb més import de cada document perquè quadri amb el «Total document» d'A3; els imports imputats s'han recalculat. Documents: ${detall}`
    );
    return ajustos.size;
  };

  const bulkResetImputacions = (despesaIds: string[], comentaris?: string) => {
    if (despesaIds.length === 0) return;
    const idSet = new Set(despesaIds);
    commit({ imputacions: imputacions.filter(imp => !idSet.has(imp.despesa_id)) });

    recordLog(
      "imputacio",
      `Imputacions Reiniciades en Bloc (${despesaIds.length} factures)`,
      `S'han esborrat les imputacions prèvies de ${despesaIds.length} factures, deixant-les a 0% Pendent.`,
      { comentaris }
    );
  };

  const bulkDeleteDespeses = (despesaIds: string[], comentaris?: string) => {
    if (despesaIds.length === 0) return;
    const idSet = new Set(despesaIds);
    commit({
      despeses: despeses.filter(d => !idSet.has(d.id)),
      imputacions: imputacions.filter(imp => !idSet.has(imp.despesa_id)),
    });

    recordLog(
      "nota_manual",
      `Factures Eliminades en Bloc (${despesaIds.length} factures)`,
      `S'han eliminat del sistema ${despesaIds.length} factures i les seves imputacions associades.`,
      { comentaris }
    );
  };

  // Account numbers compared without spaces/punctuation (as the A3 parser does)
  const sameCompte = (a: string | undefined, b: string | undefined) => {
    const ca = cleanStr(a);
    return ca !== "" && ca === cleanStr(b);
  };

  /**
   * Saves an equivalence and re-applies it to the despeses of that account that were still
   * unmapped or that had the partida of the previous equivalence. Partides assigned manually
   * to individual despeses are kept.
   */
  const upsertEquivalencia = (eq: Equivalencia): { previous?: Equivalencia; affected: number } => {
    const previous = equivalencies.find(e => sameCompte(e.compte, eq.compte));
    // An empty sort column removes it (Firestore does not accept undefined values)
    const withOrdre = (e: Equivalencia): Equivalencia => {
      if (e.ordenar_per) return e;
      const { ordenar_per: _omit, ...rest } = e;
      return rest;
    };
    const updatedEqs = previous
      ? equivalencies.map(e => (sameCompte(e.compte, eq.compte) ? withOrdre({ ...e, ...eq, compte: e.compte }) : e))
      : [...equivalencies, withOrdre(eq)];

    let affected = 0;
    const updatedDespeses = despeses.map(d => {
      if (!sameCompte(d.compte_despesa, eq.compte)) return d;
      const autoAssigned = d.partida_id === "SENSE_CORRESPONDENCIA" || (previous && d.partida_id === previous.partida_id);
      if (!autoAssigned || d.partida_id === eq.partida_id) return d;
      affected++;
      return { ...d, partida_id: eq.partida_id };
    });
    commit({ equivalencies: updatedEqs, despeses: affected > 0 ? updatedDespeses : undefined });
    return { previous, affected };
  };

  const assignPartidaToCompte = (compte: string, partidaId: string) => {
    const existing = equivalencies.find(e => sameCompte(e.compte, compte));
    const { affected } = upsertEquivalencia({
      compte,
      partida_id: partidaId,
      descripcio: existing?.descripcio || "Assignat manualment"
    });

    recordLog(
      "equivalencia",
      `Mapeig de Compte: ${compte}`,
      `Assignat a la partida ${partidaId}. ${affected} factures actualitzades (es respecten les partides assignades manualment).`
    );
  };

  // Projects CRUD
  const addProjecte = (p: Omit<Projecte, "id">): boolean => {
    const codi = p.codi.toUpperCase().trim().replace(/[^A-Z0-9_-]/g, "_");
    if (!codi) {
      alert("El codi del projecte és obligatori.");
      return false;
    }
    // A project is its centre de cost: the same code can exist for different funders
    // (e.g. IFEGEN/GEN/WIP26 and AJSBDLL/GEN/WIP26)
    const cc = centreCost({ ...p, codi }).toUpperCase();
    if (projectes.some(item => centreCost(item).toUpperCase() === cc)) {
      alert(`Ja existeix el projecte ${centreCost({ ...p, codi })}.`);
      return false;
    }
    const id = newProjecteId({ ...p, codi }, new Set(projectes.map(item => item.id)));
    commit({ projectes: [...projectes, { ...p, id, codi, actiu: true }] });

    recordLog(
      "projecte",
      `Nou Projecte Creat: ${id}`,
      `Finançador: ${p.financador || "-"} | Àrea: ${p.area || "-"} | Període: ${p.dates_text}`,
      { projecte_id: id }
    );
    return true;
  };

  const updateProjecte = (p: Projecte) => {
    // The code is the project's identity (it is the ID used by the imputacions): it can't change.
    // The active state only changes with setProjecteActiu (the form may hold a stale value).
    commit({ projectes: projectes.map(item => (item.id === p.id ? { ...p, codi: item.codi, actiu: item.actiu, justificacio_presentada: item.justificacio_presentada } : item)) });

    recordLog(
      "projecte",
      `Projecte Actualitzat: ${p.codi}`,
      `Finançador: ${p.financador || "-"} | Àrea: ${p.area || "-"} | Dates: ${p.dates_text}`,
      { projecte_id: p.id }
    );
  };

  const setPressupostos = (assignacions: { projecte_id: string; linies: LiniaPressupost[] }[], origen: string): number => {
    const byId = new Map(assignacions.map(a => [a.projecte_id, netejaLinies(a.linies)]));
    const canviats = projectes.filter(p => byId.has(p.id));
    if (canviats.length === 0) return 0;
    commit({
      projectes: projectes.map(p => {
        if (!byId.has(p.id)) return p;
        const linies = byId.get(p.id)!;
        const { pressupost_linies: _old, ...rest } = p;
        return linies.length > 0 ? { ...rest, pressupost_linies: linies } : rest;
      }),
    });
    if (refusedRef.current) return 0;
    const detall = canviats
      .map(p => {
        const l = byId.get(p.id)!;
        const total = l.reduce((s, x) => s + x.pressupost, 0);
        return `${p.codi}: ${l.length} línies (${total.toLocaleString("ca-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €)`;
      })
      .join("; ");
    recordLog(
      "projecte",
      canviats.length === 1 ? `Pressupost per línies: ${canviats[0].codi}` : `Pressupostos per línies (${canviats.length} projectes)`,
      `${origen}. ${detall}`,
      canviats.length === 1 ? { projecte_id: canviats[0].id } : undefined
    );
    return canviats.length;
  };

  /**
   * Brings the project catalog in line with the justification Excel: updates the paired projects
   * (their ID does not change, so imputations stay with them) and creates the missing ones.
   */
  const sincronitzarProjectes = (files: Pick<SyncFila, "excel" | "accio" | "projecteId">[]): { actualitzats: number; creats: number } => {
    const usedIds = new Set(projectes.map(p => p.id));
    const updates = new Map<string, ExcelProjecte>();
    const nous: Projecte[] = [];
    for (const f of files) {
      if (f.accio === "actualitzar" && f.projecteId) updates.set(f.projecteId, f.excel);
      if (f.accio === "crear") {
        const id = newProjecteId(f.excel, usedIds);
        usedIds.add(id);
        nous.push({ id, codi: f.excel.codi, nom: f.excel.nom, financador: f.excel.financador, area: f.excel.area, dates_text: f.excel.dates_text, actiu: true });
      }
    }
    if (updates.size === 0 && nous.length === 0) return { actualitzats: 0, creats: 0 };
    const updated = projectes.map(p => {
      const e = updates.get(p.id);
      if (!e) return p;
      return { ...p, codi: e.codi, nom: e.nom || p.nom, financador: e.financador, area: e.area, dates_text: e.dates_text || p.dates_text, actiu: true };
    });
    commit({ projectes: [...updated, ...nous] });
    if (refusedRef.current) return { actualitzats: 0, creats: 0 };
    recordLog(
      "projecte",
      `Catàleg de projectes actualitzat des de l'Excel (${updates.size} actualitzats, ${nous.length} nous)`,
      [
        ...Array.from(updates.entries()).map(([id, e]) => {
          const before = projectes.find(p => p.id === id)!;
          return `${centreCost(before)} → ${e.cc}`;
        }),
        ...nous.map(p => `Nou: ${centreCost(p)}`),
      ].join("; ")
    );
    return { actualitzats: updates.size, creats: nous.length };
  };

  const setProjecteActiu = (id: string, actiu: boolean) => {
    commit({ projectes: projectes.map(item => (item.id === id ? { ...item, actiu } : item)) });

    recordLog(
      "projecte",
      actiu ? `Projecte Reactivat: ${id}` : `Projecte Desactivat: ${id}`,
      actiu ? `El projecte torna a estar actiu.` : `El projecte ha estat marcat com a tancat/inactiu.`,
      { projecte_id: id }
    );
  };

  const deleteProjecte = (id: string) => setProjecteActiu(id, false);

  // Partides CRUD
  const addPartida = (p: { codi: string; nom: string }, comentaris?: string): boolean => {
    // Same style as the catalog codes (e.g. "DD_DIR.LEGAL I GI"): uppercase, spaces and dots allowed
    const rawCode = p.codi.toUpperCase().trim().replace(/\s+/g, " ").replace(/[^\p{L}\p{N} ._-]/gu, "_");
    if (!rawCode || rawCode === "DD_") {
      alert("El codi de la partida és obligatori.");
      return false;
    }
    const codi = rawCode.startsWith("DD_") ? rawCode : `DD_${rawCode}`;

    // "DD_DIR.LEGAL I GI" and "DD_DIR_LEGAL_I_GI" are the same partida
    const existing = partides.find(item => cleanStr(item.id) === cleanStr(codi));
    if (existing) {
      alert(`Ja existeix la partida ${existing.codi}${existing.activa === false ? " (donada de baixa: pots reactivar-la)" : ""}.`);
      return false;
    }

    const novaPartida: Partida = { id: codi, codi, nom: p.nom.trim() || codi, activa: true };
    commit({ partides: [...partides, novaPartida] });

    recordLog(
      "partida",
      `Nova Partida Creada: ${codi}`,
      `Nom: ${novaPartida.nom} | Estat: Activa`,
      { comentaris }
    );
    return true;
  };

  const updatePartida = (p: Partida, comentaris?: string) => {
    // `activa` undefined = unchanged (the form may hold a stale value)
    const current = partides.find(item => item.id === p.id);
    const activa = p.activa === undefined ? current?.activa !== false : p.activa !== false;
    commit({ partides: partides.map(item => (item.id === p.id ? { ...item, nom: p.nom.trim(), activa } : item)) });

    recordLog(
      "partida",
      `Partida Modificada: ${p.codi}`,
      `Nom: ${p.nom.trim()} | Estat: ${activa ? "Activa" : "Donada de Baixa"}`,
      { comentaris }
    );
  };

  const toggleBaixaPartida = (id: string, comentaris?: string, activa?: boolean) => {
    const target = partides.find(item => item.id === id);
    if (!target) return;

    const novaActiva = activa ?? target.activa === false;
    if (novaActiva === (target.activa !== false)) return;
    const estatText = novaActiva ? "Reactivada / Donada d'Alta" : "Donada de Baixa (Arxivada)";
    commit({ partides: partides.map(item => (item.id === id ? { ...item, activa: novaActiva } : item)) });

    recordLog(
      "partida",
      `Partida ${novaActiva ? "Reactivada" : "Donada de Baixa"}: ${target.codi}`,
      `La partida ha passat a estar: ${estatText}. Totes les imputacions històriques es mantenen intactes.`,
      { comentaris }
    );
  };

  // Equivalencies CRUD
  const addEquivalencia = (eq: Equivalencia) => {
    const { previous, affected } = upsertEquivalencia(eq);

    recordLog(
      "equivalencia",
      previous ? `Equivalència Modificada: ${eq.compte}` : `Equivalència Creada: ${eq.compte}`,
      `Compte ${eq.compte} (${eq.descripcio || "-"}) vinculat a la partida ${eq.partida_id}. ${affected} factures actualitzades.`
    );
  };

  const updateEquivalencia = (eq: Equivalencia) => {
    const { affected } = upsertEquivalencia(eq);

    recordLog(
      "equivalencia",
      `Equivalència Modificada: ${eq.compte}`,
      `Compte ${eq.compte} reassignat a la partida ${eq.partida_id}. ${affected} factures actualitzades.`
    );
  };

  const setOrdenarPerEquivalencia = (compte: string, columna: string) => {
    const existing = equivalencies.find(e => sameCompte(e.compte, compte));
    if (!existing || (existing.ordenar_per || "") === columna) return;
    upsertEquivalencia({ ...existing, ordenar_per: columna });
    recordLog(
      "equivalencia",
      `Ordre d'Exportació: ${existing.compte}`,
      columna
        ? `Les factures del compte ${existing.compte} s'ordenaran per la columna ${columna} al full de la partida ${existing.partida_id}.`
        : `Les factures del compte ${existing.compte} ja no s'ordenen per cap columna a l'exportació.`
    );
  };

  const deleteEquivalencia = (compte: string) => {
    commit({ equivalencies: equivalencies.filter(e => e.compte !== compte) });

    recordLog(
      "equivalencia",
      `Equivalència Eliminada: ${compte}`,
      `S'ha eliminat la correspondència per al compte ${compte}`
    );
  };

  // Manual Log Entry & Comment update
  const addManualLog = (titol: string, detall: string, comentaris?: string) => {
    recordLog("nota_manual", titol, detall, { comentaris });
  };

  const updateLogComentari = (logId: string, comentari: string) => {
    commitHistorial(historialRef.current.map(item => (item.id === logId ? { ...item, comentaris: comentari } : item)));
  };

  const deleteLogEntry = (logId: string) => {
    const target = historialRef.current.find(item => item.id === logId);
    commitHistorial(historialRef.current.filter(item => item.id !== logId));
    // Audit trail: deleting an entry leaves a record of what was deleted
    if (target) {
      recordLog(
        "nota_manual",
        `Entrada de l'Historial Eliminada`,
        `S'ha eliminat l'entrada "${target.titol}" del ${new Date(target.timestamp).toLocaleString("ca-ES")} (${target.usuari || "-"}). Detall original: ${target.detall}`
      );
    }
  };

  // Export to Excel
  const exportToExcel = () => {
    const buffer = exportJustificacionsExcel(despeses, imputacions, projectes, partides, activeExercici, equivalencies);
    const blob = new Blob([buffer as any], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Justificacions_SomLlar_${activeExercici}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const clearAllData = () => {
    commit({ despeses: [], imputacions: [] });
    recordLog("nota_manual", "Dades de Despeses Reiniciades", `S'han buidat les despeses i les imputacions de l'exercici ${activeExercici}.`);
  };

  // Restores the original catalog values without deleting what the users created afterwards
  const ordreCatalegPendent = useMemo(() => {
    const seedOrdre = new Map<string, string>();
    for (const e of seedData.equivalencies as Equivalencia[]) {
      if (e.ordenar_per && cleanStr(e.compte)) seedOrdre.set(cleanStr(e.compte), e.ordenar_per);
    }
    return equivalencies
      .filter(e => !e.ordenar_per && seedOrdre.has(cleanStr(e.compte)))
      .map(e => ({ ...e, ordenar_per: seedOrdre.get(cleanStr(e.compte))! }));
  }, [equivalencies]);

  const aplicarOrdreCataleg = () => {
    if (ordreCatalegPendent.length === 0) return 0;
    const byCompte = new Map(ordreCatalegPendent.map(e => [cleanStr(e.compte), e.ordenar_per!]));
    commit({
      equivalencies: equivalencies.map(e => {
        const ordre = byCompte.get(cleanStr(e.compte));
        return ordre && !e.ordenar_per ? { ...e, ordenar_per: ordre } : e;
      }),
    });
    recordLog(
      "equivalencia",
      "Ordre d'Exportació del Catàleg",
      `S'ha aplicat l'ordre d'exportació del catàleg a ${ordreCatalegPendent.length} comptes que no en tenien. Els comptes que ja tenien un ordre l'han mantingut.`
    );
    return ordreCatalegPendent.length;
  };

  const reloadSeedData = () => {
    const restore = <T,>(current: T[], seed: T[], key: (item: T) => string): T[] => {
      const seedMap = new Map(seed.map(item => [key(item), item]));
      const kept = current.filter(item => !seedMap.has(key(item)));
      return [...Array.from(seedMap.values()), ...kept];
    };
    commit({
      partides: restore(partides, seedData.partidas as Partida[], KEYS.partides),
      equivalencies: restore(equivalencies, seedData.equivalencies as Equivalencia[], KEYS.equivalencies),
      // A submitted justification stays submitted
      projectes: restore(projectes, seedData.projectes as Projecte[], KEYS.projectes).map(p => {
        const presentada = projectes.find(x => x.id === p.id)?.justificacio_presentada;
        return presentada && !p.justificacio_presentada ? { ...p, justificacio_presentada: presentada } : p;
      }),
    });
    recordLog("nota_manual", "Catàleg Restaurat", "S'han restaurat els valors originals de les partides, equivalències i projectes del catàleg inicial. Els elements creats posteriorment s'han mantingut.");
  };

  return (
    <JustificacionsContext.Provider
      value={{
        modeConsulta,
        permisos: permisos ?? null,
        desarPermisos,
        altresExercicis,
        demanarAltresExercicis: setAltresDemanats,
        marcarCanvisRevisats,
        setJustificacioPresentada,
        revisarForaPeriode,
        despeses,
        imputacions,
        projectes,
        partides,
        equivalencies,
        historial,
        isLoading,
        isCloudSynced: cloudEnabled,
        cloudStatus,
        syncError,
        clearSyncError: () => setSyncError(null),
        prepareMigration,
        runMigration,
        activeExercici,
        setActiveExercici,
        importA3File,
        saveImputacions,
        addProjecte,
        updateProjecte,
        setPressupostos,
        deleteProjecte,
        setProjecteActiu,
        sincronitzarProjectes,
        addPartida,
        updatePartida,
        toggleBaixaPartida,
        addEquivalencia,
        updateEquivalencia,
        deleteEquivalencia,
        setOrdenarPerEquivalencia,
        ordreCatalegPendent,
        aplicarOrdreCataleg,
        assignPartidaToCompte,
        bulkAssignPartida,
        unificarPartides,
        bulkImputar,
        importImputacionsTreball,
        bulkResetImputacions,
        quadrarDesquadresA3,
        corregirDespesa: corregirDespesaAction,
        desferCorreccioDespesa,
        bulkDeleteDespeses,
        addManualLog,
        updateLogComentari,
        deleteLogEntry,
        exportToExcel,
        clearAllData,
        reloadSeedData,
      }}
    >
      {isLoading && !hasLoadedOnce ? (
        loadingScreen
      ) : (
        <>
          {children}
          {/* Switching exercici: the screen stays mounted (filters, selection) under the loader */}
          {isLoading && (
            <div className="fixed inset-0 z-[60] bg-slate-100/80 backdrop-blur-sm" role="status" aria-live="polite">
              {loadingScreen}
            </div>
          )}
        </>
      )}
    </JustificacionsContext.Provider>
  );
}

export function useJustificacions() {
  const context = useContext(JustificacionsContext);
  if (!context) {
    throw new Error("useJustificacions ha de ser utilitzat dins de JustificacionsProvider");
  }
  return context;
}
