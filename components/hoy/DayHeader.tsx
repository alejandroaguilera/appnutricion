import { localDayString } from "@/lib/date";
import type { MacroResumen } from "@/lib/nutrition/summary";
import { Barra, MacroBars, pct } from "@/components/hoy/MacroBars";

// "domingo, 29 de noviembre" → "Domingo 29 de noviembre". El `capitalize`
// de CSS ponía mayúscula también a "De" y a "Noviembre".
export function fechaLarga(fecha: string): string {
  const s = new Date(`${fecha}T12:00:00`)
    .toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })
    .replace(",", "");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const fmt = (n: number) => Math.round(n).toLocaleString("es-MX");

// Lo que falta para decidir la siguiente comida, dicho como dato. Pasarse
// no es un error: se dice cuánto, sin color de alarma (§7.4).
function restante(macros: MacroResumen, esHoy: boolean): { kcal: string; proteina: string | null } | null {
  if (macros.kcalObjetivo <= 0) return null;

  const faltaKcal = Math.round(macros.kcalObjetivo - macros.kcalActual);
  const kcal =
    faltaKcal > 0
      ? esHoy
        ? `Quedan ${fmt(faltaKcal)} kcal`
        : `A ${fmt(faltaKcal)} kcal del objetivo`
      : faltaKcal < 0
        ? `${fmt(-faltaKcal)} kcal sobre el objetivo`
        : "En el objetivo de kcal";

  let proteina: string | null = null;
  if (macros.proteinaObjetivo > 0) {
    const faltaP = Math.round(macros.proteinaObjetivo - macros.proteinaActual);
    proteina = faltaP > 0 ? `y ${fmt(faltaP)} g de proteína` : "proteína cubierta";
  }

  return { kcal, proteina };
}

// Cabecera del día: fecha, kcal con una sola barra, lo que queda y P/C/G.
// Responde de un vistazo "cómo voy hoy y qué me falta". Sin ✗ rojos ni
// caritas: un día fuera de objetivo es un dato neutro (§7.4).
export function DayHeader({
  fecha,
  macros,
  nEntradas,
}: {
  fecha: string;
  macros: MacroResumen;
  nEntradas: number;
}) {
  const esHoy = fecha === localDayString();
  const resto = restante(macros, esHoy);

  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="min-w-0 truncate text-lg font-semibold text-foreground">{fechaLarga(fecha)}</h1>
        <p className="shrink-0 text-xs text-muted">
          {nEntradas} {nEntradas === 1 ? "registro" : "registros"}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-end justify-between gap-3">
          <p className="shrink-0 tabular-nums leading-none">
            <span className="text-3xl font-semibold text-foreground">{fmt(macros.kcalActual)}</span>
            {macros.kcalObjetivo > 0 && (
              <span className="text-sm text-muted"> / {fmt(macros.kcalObjetivo)}</span>
            )}
            <span className="text-sm text-muted"> kcal</span>
          </p>
          {resto && (
            <p className="min-w-0 text-right text-sm leading-tight tabular-nums">
              <span className="block text-foreground">{resto.kcal}</span>
              {resto.proteina && <span className="block text-xs text-muted">{resto.proteina}</span>}
            </p>
          )}
        </div>
        {macros.kcalObjetivo > 0 && (
          <Barra valor={pct(macros.kcalActual, macros.kcalObjetivo)} className="bg-primary" />
        )}
      </div>

      <MacroBars macros={macros} />
    </header>
  );
}
