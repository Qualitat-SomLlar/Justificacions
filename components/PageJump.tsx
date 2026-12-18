"use client";

import React, { useEffect, useState } from "react";

/** Field to go straight to a page: typed number, applied with Enter or on leaving the field. */
export default function PageJump({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  const [value, setValue] = useState(String(page));
  useEffect(() => setValue(String(page)), [page]);

  const apply = () => {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || value.trim() === "") {
      setValue(String(page));
      return;
    }
    const target = Math.min(totalPages, Math.max(1, n));
    setValue(String(target));
    if (target !== page) onChange(target);
  };

  if (totalPages <= 1) return null;
  return (
    <label className="flex items-center space-x-1.5 text-xs text-slate-500">
      <span>Anar a la pàgina</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={totalPages}
        value={value}
        onChange={e => setValue(e.target.value)}
        onBlur={apply}
        onKeyDown={e => {
          if (e.key === "Enter") {
            e.preventDefault();
            apply();
          }
        }}
        aria-label={`Anar a la pàgina (1 a ${totalPages})`}
        className="w-16 px-2 py-1 rounded-md border border-slate-200 bg-white text-slate-700 font-semibold text-center focus:outline-none focus:ring-2 focus:ring-emerald-300"
      />
    </label>
  );
}
