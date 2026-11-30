"use client";

import { useState } from "react";
import { updateDayLogField } from "@/lib/db/dayLogs";
import type { DayLogRecord } from "@/lib/db/types";

export function DayNoteField({
  fecha,
  dayLog,
  onChange,
}: {
  fecha: string;
  dayLog: DayLogRecord | null;
  onChange: (updated: DayLogRecord) => void;
}) {
  const [value, setValue] = useState(dayLog?.notas ?? "");

  const commit = async () => {
    const notas = value.trim() === "" ? null : value;
    // Tocar el campo y salir sin escribir no es un cambio: antes cada blur
    // encolaba un PUT del día (y creaba un DayLog vacío si no existía).
    if (notas === (dayLog?.notas ?? null)) return;
    const updated = await updateDayLogField(fecha, { notas });
    onChange(updated);
  };

  return (
    <textarea
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => void commit()}
      placeholder="Nota del día (opcional)"
      rows={2}
      className="w-full resize-none rounded-xl border border-border bg-surface-raised px-3 py-2 text-base text-foreground placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    />
  );
}
