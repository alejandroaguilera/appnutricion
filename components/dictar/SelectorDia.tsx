"use client";

import { Chip } from "@/components/ui/chip";
import { localDayString } from "@/lib/date";
import { fechaLarga } from "./borrador";

function diaAnterior(fecha: string): string {
  const [y, m, d] = fecha.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) - 86_400_000);
  return t.toISOString().slice(0, 10);
}

// De qué día es lo que se dicta. Lo normal es "hoy" por la noche o "ayer" a
// la mañana siguiente; cualquier otro día pasado va por el selector nativo.
// Nunca un día futuro: no hay forma de adelantar el diario.
export function SelectorDia({
  fecha,
  onCambiar,
  bloqueado,
}: {
  fecha: string;
  onCambiar: (fecha: string) => void;
  bloqueado: boolean;
}) {
  const hoy = localDayString();
  const ayer = diaAnterior(hoy);
  const otro = fecha !== hoy && fecha !== ayer;

  if (bloqueado) {
    return <p className="text-xs text-muted first-letter:uppercase">{fechaLarga(fecha)}</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Chip selected={fecha === hoy} onClick={() => onCambiar(hoy)}>
        Hoy
      </Chip>
      <Chip selected={fecha === ayer} onClick={() => onCambiar(ayer)}>
        Ayer
      </Chip>
      <label
        className={
          "relative flex h-11 items-center rounded-full border px-4 text-sm font-medium " +
          (otro ? "border-primary bg-primary text-primary-foreground" : "border-border bg-surface-raised text-foreground")
        }
      >
        <span className="inline-block first-letter:uppercase">{otro ? fechaLarga(fecha) : "Otro día"}</span>
        {/* El input nativo cubre el chip entero: el selector de fecha del
            sistema es mejor en el teléfono que cualquier calendario propio. */}
        <input
          type="date"
          value={fecha}
          max={hoy}
          aria-label="Elegir otro día"
          onChange={(e) => {
            const v = e.target.value;
            if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v <= hoy) onCambiar(v);
          }}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
