/**
 * Who can edit. The list is kept in the database (not in the code, which is public) and is managed
 * from the Permisos screen. Until someone saves it, every authorised account edits, as before the
 * roles existed. firestore.rules enforces the same thing on the server: keep both in step.
 */
export interface Permisos {
  editors: string[];
  actualitzat?: string;
  usuari?: string;
}

export const normEmail = (e: string | null | undefined) => String(e || "").trim().toLowerCase();

/** A stored value that is not a valid list counts as no list. */
export function readPermisos(data: unknown): Permisos | null {
  const d = data as Partial<Permisos> | null | undefined;
  if (!d || !Array.isArray(d.editors)) return null;
  const editors = Array.from(new Set(d.editors.filter(e => typeof e === "string").map(normEmail).filter(Boolean)));
  return editors.length > 0 ? { editors, actualitzat: d.actualitzat, usuari: d.usuari } : null;
}

export function potEditar(email: string | null | undefined, permisos: Permisos | null): boolean {
  return !permisos || permisos.editors.includes(normEmail(email));
}

/** Null when the list can be saved; otherwise why not. */
export function validarEditors(editors: string[], jo: string | null | undefined, permes: (email: string) => boolean): string | null {
  const llista = editors.map(normEmail).filter(Boolean);
  if (!llista.includes(normEmail(jo))) return "El teu compte ha de continuar a la llista: si no, perdries l'edició en desar.";
  const fora = llista.filter(e => !permes(e));
  if (fora.length > 0) return `Aquests comptes no tenen accés a la plataforma: ${fora.join(", ")}.`;
  return null;
}
