import Link from "next/link";
import { ChevronRight, Mic } from "lucide-react";

// Acceso directo a dictar el día completo de una vez: es el camino con menos
// fricción cuando hay varios tiempos sin registrar. La ruta `/dictar/nueva`
// es contrato con la función "Dictar el día"; en un día pasado lleva la
// fecha, igual que el `+` de cada tiempo.
export function DictarDiaCard({ fecha, esHoy }: { fecha: string; esHoy: boolean }) {
  const href = esHoy ? "/dictar/nueva" : `/dictar/nueva?fecha=${fecha}`;

  return (
    <Link
      href={href}
      className="flex min-h-16 items-center gap-3 rounded-2xl border border-primary/30 bg-primary/10 py-2.5 pl-3 pr-2 transition-transform duration-150 ease-[var(--ease-out)] active:scale-[0.98]"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Mic className="size-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">
          {esHoy ? "Dictar mi día" : "Dictar este día"}
        </span>
        <span className="block text-xs leading-snug text-muted">
          {esHoy
            ? "Cuéntame todo lo que comiste y lo registro"
            : "Cuéntame lo que comiste ese día y lo registro"}
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
