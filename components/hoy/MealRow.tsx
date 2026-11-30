import Link from "next/link";
import { MessageCircle, Clock } from "lucide-react";
import { bucketNombreForClave } from "@/lib/nutrition/groups";
import type { MealEntryRecord, MealEntryPortionRecord } from "@/lib/db/types";

// Renglón por comida, al estilo de las capturas de referencia: qué fue,
// cuánto, a qué hora y su aporte. Es la superficie que de verdad se lee — la
// cuadrícula de porciones del §3.1 se conserva debajo como verificación del
// plan, no como la lista principal.
export function MealRow({
  entry,
  portions,
  slotNombre,
}: {
  entry: MealEntryRecord;
  portions: MealEntryPortionRecord[];
  slotNombre: string;
}) {
  const kcal = portions.reduce((a, p) => a + p.kcal, 0);
  const proteina = portions.reduce((a, p) => a + p.proteinaG, 0);

  // Si las porciones traen nombre (registro por IA o por platillo detallado)
  // se listan tal cual; si no, se cae a las etiquetas de grupo.
  const conNombre = portions.filter((p) => p.nombre);
  const detalle =
    conNombre.length > 0
      ? conNombre.map((p) => [p.nombre, p.cantidad].filter(Boolean).join(" ")).join(", ")
      : portions
          .filter((p) => p.porciones > 0)
          .map((p) =>
            p.foodGroupClave ? `${p.porciones} ${bucketNombreForClave(p.foodGroupClave)}` : null
          )
          .filter(Boolean)
          .join(" · ");

  const hora = entry.horaRegistro.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  const pendiente = entry.estadoClasificacion === "pendiente";

  return (
    // El divisor va en el <li>: en el <Link> `last:` siempre aplicaba (es el
    // único hijo de su <li>) y los renglones salían sin separación.
    <li className="border-b border-border last:border-b-0">
      <Link href={`/comida/${entry.id}`} className="flex items-start gap-3 py-2.5">
        {entry.fotoPrincipalId && (
          // Dimensiones fijas + lazy/async: la miniatura no empuja el renglón
          // al llegar ni compite con el primer pintado de la pantalla.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`/api/photos/${entry.fotoPrincipalId}?mini=1`}
            alt=""
            width={44}
            height={44}
            loading="lazy"
            decoding="async"
            className="size-11 shrink-0 rounded-lg bg-surface-raised object-cover"
          />
        )}

        <div className="min-w-0 flex-1">
          {/* El título puede ir en dos líneas: "Batido de proteína post-gym"
              truncado a la mitad no dice qué fue. El detalle sí va en una. */}
          <p className="flex items-start gap-1.5 text-sm font-medium leading-snug text-foreground">
            {entry.origen === "telegram" && (
              <MessageCircle
                className="mt-0.5 size-3.5 shrink-0 text-muted"
                aria-label="Registrado por Telegram"
              />
            )}
            <span className="line-clamp-2 break-words">{entry.titulo ?? slotNombre}</span>
          </p>
          {detalle && <p className="mt-0.5 truncate text-xs text-muted">{detalle}</p>}
          <p className="mt-0.5 flex min-w-0 items-center gap-1 text-xs text-muted">
            <Clock className="size-3 shrink-0" aria-hidden />
            {hora}
            {pendiente && (
              <span className="truncate text-warning">
                {" "}
                · sin clasificar{entry.notas ? ` (${entry.notas})` : ""}
              </span>
            )}
          </p>
        </div>

        <div className="shrink-0 text-right text-sm tabular-nums">
          <p className="font-medium text-foreground">{Math.round(kcal)} kcal</p>
          <p className="text-xs text-macro-p">{Math.round(proteina)} g P</p>
        </div>
      </Link>
    </li>
  );
}
