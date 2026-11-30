import { APP_TIME_ZONE } from "@/lib/date";
import type { PlanSlotRecord } from "@/lib/db/types";

// "HH:MM" (o "HH:MM:SS") → minutos del día; null si no se puede leer.
export function minutosDeHora(hora: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

// "08:00" → "8:00": la hora sugerida es una pista, no un horario de tren.
export function horaCorta(hora: string): string | null {
  const min = minutosDeHora(hora);
  if (min === null) return null;
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;
}

function minutosAhora(ahora: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(ahora)
    .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {} as Record<string, string>);
  return Number(parts.hour) * 60 + Number(parts.minute);
}

// El tiempo "de ahora" contra los slots REALES del plan: el de hora sugerida
// más cercana. `currentSlotForTime` (lib/logic/mealSlot.ts) usa rangos fijos
// y devuelve `snack_am`, que el Bloque 3 no tiene; esto sigue funcionando si
// el plan agrega, quita o renombra tiempos. En empate gana el que viene
// (a medio camino entre dos tiempos, lo útil es el siguiente). Los slots sin
// hora legible no participan.
export function slotActual(
  slots: PlanSlotRecord[],
  ahora: Date,
  timeZone: string = APP_TIME_ZONE
): string | null {
  const now = minutosAhora(ahora, timeZone);
  let mejor: { clave: string; distancia: number; hora: number } | null = null;
  for (const s of slots) {
    const hora = minutosDeHora(s.horaSugerida);
    if (hora === null) continue;
    const distancia = Math.abs(hora - now);
    if (
      !mejor ||
      distancia < mejor.distancia ||
      (distancia === mejor.distancia && hora > mejor.hora)
    ) {
      mejor = { clave: s.clave, distancia, hora };
    }
  }
  return mejor?.clave ?? null;
}
