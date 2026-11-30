"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { localDayString } from "@/lib/date";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { MealRow } from "@/components/hoy/MealRow";
import { DictarDiaCard } from "@/components/hoy/DictarDiaCard";
import { horaCorta, slotActual } from "@/components/hoy/slotActual";
import { useAhora } from "@/components/hoy/useAhora";
import type { MealWithPortions } from "@/lib/hooks/useHoyData";
import type { PlanSlotRecord } from "@/lib/db/types";

const kcalDe = (meals: MealWithPortions[]) =>
  Math.round(meals.reduce((a, m) => a + m.portions.reduce((b, p) => b + p.kcal, 0), 0));

// El `+` es un blanco de 44 px dentro de una fila que también es tocable.
// Relleno sólido solo en el tiempo de ahora; en los demás, tinte suave: cinco
// círculos verdes sólidos competían con todo lo demás de la pantalla.
function BotonMas({ destacado }: { destacado: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-full",
        destacado ? "bg-primary text-primary-foreground" : "bg-primary/15 text-primary"
      )}
    >
      <Plus className="size-5" />
    </span>
  );
}

function Encabezado({
  slot,
  actual,
  kcal,
}: {
  slot: PlanSlotRecord;
  actual: boolean;
  kcal: number | null;
}) {
  const hora = horaCorta(slot.horaSugerida);
  return (
    <span className="flex min-w-0 flex-1 items-baseline gap-x-2">
      <span className="min-w-0 truncate text-sm font-semibold text-foreground">{slot.nombre}</span>
      <span className="shrink-0 text-xs tabular-nums text-muted">
        {[hora, slot.esOpcional ? "opcional" : null].filter(Boolean).join(" · ")}
      </span>
      {actual && <span className="shrink-0 text-xs font-medium text-primary">ahora</span>}
      {kcal !== null && (
        <span className="ml-auto shrink-0 text-sm tabular-nums text-foreground">{kcal} kcal</span>
      )}
    </span>
  );
}

// Los tiempos del día, con el `+` siempre visible. Un tiempo vacío es un
// renglón compacto (nombre, hora sugerida, `+`): sin registro es un dato
// neutro, no un "Pendiente" que ocupa una tarjeta entera y empuja fuera de
// vista porciones, agua y peso. Una segunda entrada en el mismo slot es lo
// normal. En un día pasado el enlace lleva la fecha: sin eso el historial se
// podía leer y no se podía completar (la cena olvidada).
export function DaySlots({
  fecha,
  slots,
  meals,
}: {
  fecha: string;
  slots: PlanSlotRecord[];
  meals: MealWithPortions[];
}) {
  const ahora = useAhora();
  const esHoy = fecha === localDayString(ahora);
  const ordenados = [...slots].sort((a, b) => a.orden - b.orden);
  // Solo hoy tiene un "ahora"; en un día pasado todos los tiempos pesan igual.
  const claveActual = esHoy ? slotActual(ordenados, ahora) : null;

  const porSlot = new Map<string, MealWithPortions[]>();
  for (const m of meals) {
    const lista = porSlot.get(m.entry.clave);
    if (lista) lista.push(m);
    else porSlot.set(m.entry.clave, [m]);
  }

  const clavesDelPlan = new Set<string>(ordenados.map((s) => s.clave));
  const huerfanas = [...porSlot].filter(([clave]) => !clavesDelPlan.has(clave));
  const qs = esHoy ? "" : `?fecha=${fecha}`;

  return (
    <section className="flex flex-col gap-2">
      <DictarDiaCard fecha={fecha} esHoy={esHoy} />

      <h2 className="sr-only">Tiempos de comida</h2>

      {ordenados.map((slot) => {
        const delSlot = porSlot.get(slot.clave) ?? [];
        const actual = slot.clave === claveActual;
        const href = `/registrar/${slot.clave}${qs}`;
        const etiqueta = `Registrar en ${slot.nombre}`;

        if (delSlot.length === 0) {
          return (
            <Link
              key={slot.id}
              href={href}
              aria-label={etiqueta}
              className={cn(
                "flex min-h-14 items-center gap-3 rounded-2xl border bg-surface py-1.5 pl-4 pr-2 transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.98]",
                actual ? "border-primary/50" : "border-border"
              )}
            >
              <Encabezado slot={slot} actual={actual} kcal={null} />
              <BotonMas destacado={actual} />
            </Link>
          );
        }

        return (
          <Card key={slot.id} className={cn("px-3 pb-1 pt-1.5", actual && "border-primary/50")}>
            <Link
              href={href}
              aria-label={etiqueta}
              className="-mx-1 flex min-h-11 items-center gap-3 rounded-xl pl-2 pr-0 active:bg-surface-raised"
            >
              <Encabezado slot={slot} actual={actual} kcal={kcalDe(delSlot)} />
              <BotonMas destacado={actual} />
            </Link>
            <ul className="px-1">
              {delSlot.map(({ entry, portions }) => (
                <MealRow key={entry.id} entry={entry} portions={portions} slotNombre={slot.nombre} />
              ))}
            </ul>
          </Card>
        );
      })}

      {/* Entradas cuyo tiempo ya no existe en el plan vigente. Siguen
          sumando; si no se ven, parecen un dato perdido. */}
      {huerfanas.map(([clave, delSlot]) => (
        <Card key={clave} className="px-3 pb-1 pt-3">
          <p className="flex items-baseline gap-2 px-1">
            <span className="min-w-0 truncate text-sm font-semibold capitalize text-foreground">
              {clave.replace(/_/g, " ")}
            </span>
            <span className="shrink-0 text-xs text-muted">fuera del plan vigente</span>
            <span className="ml-auto shrink-0 text-sm tabular-nums text-foreground">
              {kcalDe(delSlot)} kcal
            </span>
          </p>
          <ul className="px-1">
            {delSlot.map(({ entry, portions }) => (
              <MealRow key={entry.id} entry={entry} portions={portions} slotNombre={clave} />
            ))}
          </ul>
        </Card>
      ))}
    </section>
  );
}
