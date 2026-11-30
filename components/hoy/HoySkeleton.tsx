import { cn } from "@/lib/utils";

function Bloque({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-surface-raised", className)} />;
}

// Reserva el layout de Hoy mientras se lee IndexedDB y se reconcilia: mismas
// alturas que la cabecera, la tarjeta de dictar y los cinco tiempos vacíos,
// para que nada salte al llegar los datos. Antes era un "Cargando…" de una
// línea y toda la pantalla aparecía de golpe.
export function HoySkeleton({ tiempos = 5, conDia = true }: { tiempos?: number; conDia?: boolean }) {
  return (
    <div aria-busy="true" aria-label="Cargando el día" className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <Bloque className="h-7 w-52" />
          <Bloque className="h-4 w-16" />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-end justify-between gap-3">
            <Bloque className="h-8 w-36" />
            <Bloque className="h-8 w-28" />
          </div>
          <Bloque className="h-1.5 w-full rounded-full" />
        </div>
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((i) => (
            <Bloque key={i} className="h-[1.625rem]" />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Bloque className="h-16 rounded-2xl" />
        {Array.from({ length: tiempos }, (_, i) => (
          <Bloque key={i} className="h-14 rounded-2xl" />
        ))}
      </div>

      <div className="border-t border-border pt-4">
        <Bloque className="mb-2 h-4 w-20" />
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="py-1.5">
            <Bloque className="h-5" />
          </div>
        ))}
      </div>

      {conDia && (
        <div className="flex flex-col gap-4 border-t border-border pt-4">
          <Bloque className="h-11" />
          <Bloque className="h-11 w-40" />
          <Bloque className="h-16 rounded-xl" />
        </div>
      )}
    </div>
  );
}
