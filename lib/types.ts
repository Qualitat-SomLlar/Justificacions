export interface Despesa {
  id: string;
  numapunte: string;
  ndoc_a3: string;
  financador: string;
  area: string;
  projecte_a3: string;
  pis: string;
  compte_despesa: string;
  descripcio_compte: string;
  proveidor: string;
  cif: string;
  factura: string;
  data_emissio: string;
  data_pagament: string;
  descripcio_linia: string;
  any_fiscal: number;
  base_imposable: number;
  iva: number;
  irpf: number;
  cost_total: number;
  total_factura: number;
  /** «Total document» of A3 (whole document, all its lines): to detect cents mismatches */
  total_document_a3?: number;
  /** Cents added in the app (to the IVA) so the document adds up to the A3 «Total document» */
  ajust_a3?: number;
  /** Fields corrected by hand in the app (kept when A3 is uploaded again) */
  correccio?: CorreccioDespesa;
  partida_id: string;
  partida_nom?: string;
  /** A3 changed the invoice and nobody has reviewed it yet */
  modificat_a3?: boolean;
  /** What A3 changed since the last review (empty for changes detected before the detail was kept) */
  canvis_a3?: CanviA3[];
  es_compartida?: boolean;
  /** Part of the cost that is deliberately not charged to any project (e.g. months outside the funded period) */
  no_subvencionable?: NoSubvencionable;
  /** Someone checked the split suggested from the billed period (valid only for that period) */
  periode_facturat_revisat?: RevisioPeriodeFacturat;
  estat: 'pendent' | 'parcial' | 'completada' | 'excedida';
  percentatge_total: number;
  import_total: number;
}

/** Share of an invoice marked as not eligible: the amount is derived from the cost, so it follows A3 changes */
export interface NoSubvencionable {
  percentatge: number;
  motiu?: string;
  data: string;
  usuari?: string;
}

export interface RevisioPeriodeFacturat {
  desde: string;
  fins: string;
  data: string;
  usuari?: string;
}

/** A value of an invoice that changed in A3 between two uploads, pending review */
export interface CanviA3 {
  camp: string;
  abans: string | number;
  ara: string | number;
  data: string;
}

export type CampCorregible =
  | "proveidor" | "cif" | "factura" | "data_emissio" | "descripcio_linia"
  | "compte_despesa" | "descripcio_compte" | "pis" | "base_imposable" | "iva" | "irpf";

/** Bulk imputation: replace what the invoices have, or add to it */
export type ModeImputacioBloc = "substituir" | "afegir";

export interface CorreccioDespesa {
  /** Corrected value of each field */
  valors: Partial<Record<CampCorregible, string | number>>;
  /** Value of the same fields in A3 */
  originals: Partial<Record<CampCorregible, string | number>>;
  usuari?: string;
  data: string;
  motiu?: string;
}

export interface Imputacio {
  id: string;
  despesa_id: string;
  projecte_id: string;
  percentatge: number;
  import: number;
  observacions?: string;
  data_actualitzacio: string;
  usuari?: string;
  /** Someone checked that this invoice, dated outside the project's period, is right */
  fora_periode_revisat?: RevisioForaPeriode;
}

/** The review is only valid for the invoice date and the period it was made with. */
export interface RevisioForaPeriode {
  data: string;
  usuari?: string;
  data_emissio: string;
  dates_text: string;
}

export interface Projecte {
  id: string;
  codi: string;
  nom: string;
  financador: string;
  area: string;
  dates_text: string;
  pressupost_total?: number;
  /** Budget committed with the funder, by category, to compare with what is imputed */
  pressupost_linies?: LiniaPressupost[];
  /** The justification has been submitted to the funder: its imputed amounts are locked */
  justificacio_presentada?: { data: string; usuari?: string };
  actiu: boolean;
}

/** A budget category committed with the funder (e.g. «Lloguers d'espais») and the partides it covers. */
export interface LiniaPressupost {
  id: string;
  nom: string;
  /** Heading the category belongs to (e.g. «Despeses directes») */
  grup?: string;
  /** Amount committed with the funder */
  pressupost: number;
  /** Partides (DD_...) whose imputations to the project count for this category */
  partides: string[];
  /** Also justified with sources outside the app (e.g. personal, from the RRHH workbook) */
  altres_fonts?: boolean;
  /** Amount justified outside the app, typed in by hand */
  import_altres?: number;
}

export interface Partida {
  id: string;
  codi: string;
  nom: string;
  activa?: boolean;
}

export interface Equivalencia {
  compte: string;
  descripcio: string;
  partida_id: string;
  /** Column of the exported partida sheet (one of ORDENAR_PER_OPCIONS) by which this account's invoices are sorted */
  ordenar_per?: string;
}

export interface ImportSummary {
  totalFilesLlegides: number;
  facturesNoves: number;
  facturesExistents: number;
  facturesModificades: number;
  senseCorrespondencia: number;
  despeses: Despesa[];
  /** Factures del fitxer amb any fiscal d'un altre exercici: no s'han importat */
  ignoradesAltreExercici?: number;
  fullUtilitzat?: string;
  columnesDetectades?: { camp: string; nomColumna: string; trobada: boolean }[];
  comptesSenseCorrespondencia?: { compte: string; descripcio: string; count: number }[];
  /** IDs de despeses existents d'un document present a la importació que l'A3 ja no té (orfes) */
  despesesOrfes?: string[];
  /** Orfes eliminades (no tenien imputacions) */
  orfesEliminades?: number;
  /** Orfes que es mantenen perquè tenen imputacions: marcades com a modificades a l'A3 */
  orfesAmbImputacions?: number;
  /** IDs de despeses existents amb nº d'apunt dins del rang del fitxer que no hi apareixen */
  despesesDesaparegudes?: string[];
  /** Nº de document A3 de les despeses desaparegudes (per mostrar-les) */
  docsDesapareguts?: string[];
  /** IDs de despeses de nòmines sense equivalència desades per versions anteriors: s'eliminen */
  despesesPersonals?: string[];
  /** Despeses de nòmines eliminades en aquesta importació */
  personalsEliminades?: number;
  /** Línies de nòmines (comptes 640-642) sense equivalència: no s'importen */
  liniesPersonalExcloses?: number;
  /** Imputacions de projectes presentats que mantenen l'import encara que l'A3 ha canviat el cost */
  imputacionsPresentades?: number;
  /** Codis d'aquests projectes */
  projectesPresentatsAfectats?: string[];
  /** Fulls addicionals del fitxer importats juntament amb el principal (p. ex. «Negatius») */
  fullsAfegits?: string[];
}

export interface LogEntry {
  id: string;
  timestamp: string;
  tipus: 'imputacio' | 'importacio_a3' | 'projecte' | 'equivalencia' | 'partida' | 'nota_manual';
  titol: string;
  detall: string;
  usuari?: string;
  despesa_id?: string;
  projecte_id?: string;
  comentaris?: string;
}
