/** Alphabetical comparison for option lists: Catalan collation, case/accent-insensitive, numbers in natural order. */
export function compareText(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? "").trim().localeCompare((b ?? "").trim(), "ca", { numeric: true, sensitivity: "base" });
}

/** Returns a new array sorted alphabetically by the given label. */
export function sortByLabel<T>(items: readonly T[], label: (item: T) => string | null | undefined): T[] {
  return [...items].sort((a, b) => compareText(label(a), label(b)));
}

/** Projects by code, then funder and area (same code can exist under several funders). */
export function sortProjectes<T extends { codi: string; financador?: string; area?: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareText(a.codi, b.codi) || compareText(a.financador, b.financador) || compareText(a.area, b.area));
}

/** Budget lines by code. */
export function sortPartides<T extends { codi: string }>(items: readonly T[]): T[] {
  return sortByLabel(items, p => p.codi);
}
