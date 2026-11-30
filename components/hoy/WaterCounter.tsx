"use client";

import { useRef } from "react";
import { Droplet, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { updateDayLogField } from "@/lib/db/dayLogs";
import type { DayLogRecord } from "@/lib/db/types";

const litros = (ml: number) => (ml / 1000).toLocaleString("es-MX", { maximumFractionDigits: 2 });

export function WaterCounter({
  fecha,
  dayLog,
  objetivoL,
  onChange,
}: {
  fecha: string;
  dayLog: DayLogRecord | null;
  objetivoL: number;
  onChange: (updated: DayLogRecord) => void;
}) {
  const aguaMl = dayLog?.aguaMl ?? 0;
  const objetivoMl = Math.round(objetivoL * 1000);

  // Dos toques rápidos leían el mismo `aguaMl` de props (el segundo antes de
  // que el primero volviera de IndexedDB) y uno se perdía. Ahora se acumula
  // sobre el último valor escrito y las escrituras salen en fila.
  const ultimo = useRef<number | null>(null);
  const cola = useRef<Promise<void>>(Promise.resolve());

  const sumar = (delta: number) => {
    const base = ultimo.current ?? aguaMl;
    const nuevo = Math.max(0, base + delta);
    if (nuevo === base) return;
    ultimo.current = nuevo;
    cola.current = cola.current
      .then(async () => {
        const updated = await updateDayLogField(fecha, { aguaMl: nuevo });
        onChange(updated);
      })
      .catch(() => {})
      .finally(() => {
        if (ultimo.current === nuevo) ultimo.current = null;
      });
  };

  return (
    <div className="flex items-center gap-3">
      <Droplet className="size-5 shrink-0 text-macro-p" aria-hidden />
      <span className="min-w-0 flex-1 text-sm tabular-nums text-foreground">
        {litros(aguaMl)} <span className="text-muted">/ {litros(objetivoMl)} L</span>
      </span>
      <div className="flex shrink-0 items-center gap-1.5">
        {/* Corregir un toque de más, discreto: sin borde y sin texto. */}
        <Button
          size="icon"
          variant="ghost"
          aria-label="Quitar 250 ml"
          disabled={aguaMl <= 0}
          onClick={() => sumar(-250)}
          className="text-muted"
        >
          <Minus />
        </Button>
        <Button size="sm" variant="secondary" onClick={() => sumar(250)}>
          +250 ml
        </Button>
        <Button size="sm" variant="secondary" onClick={() => sumar(500)}>
          +500 ml
        </Button>
      </div>
    </div>
  );
}
