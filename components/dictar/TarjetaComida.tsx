"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Trash2 } from "lucide-react";
import { EditorPorciones } from "@/components/registrar/EditorPorciones";
import {
  aPorcionesEditables,
  desdePorcionesEditables,
  formatoKcal,
  macrosDeComida,
  macrosDeItem,
} from "./borrador";
import type {
  ComidaBorrador,
  FoodGroupRecord,
  FoodItemRecord,
  PlanSlotRecord,
} from "@/lib/db/types";

// Una comida del borrador del día. Todo lo que muestra se calcula aquí con las
// tasas locales: es el mismo número que va a congelar `registerMeal`.
export function TarjetaComida({
  comida,
  slots,
  foodGroups,
  foodItems,
  gruposPorClave,
  soloLectura,
  onCambiar,
  onQuitar,
}: {
  comida: ComidaBorrador;
  slots: PlanSlotRecord[];
  foodGroups: FoodGroupRecord[];
  foodItems: FoodItemRecord[];
  gruposPorClave: Map<string, FoodGroupRecord>;
  soloLectura: boolean;
  onCambiar: (c: ComidaBorrador) => void;
  onQuitar: () => void;
}) {
  const [editando, setEditando] = useState(false);
  const [confirmandoQuitar, setConfirmandoQuitar] = useState(false);

  const total = macrosDeComida(comida, gruposPorClave);
  const idPorClave = new Map(foodGroups.map((g) => [g.clave, g.id]));
  const grupoPorId = new Map(foodGroups.map((g) => [g.id, g]));
  const items = comida.items.filter((i) => i.porciones > 0);

  return (
    <li className="rounded-2xl border border-border bg-surface p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {soloLectura ? (
            <p className="text-xs font-medium uppercase tracking-wide text-muted">
              {slots.find((s) => s.clave === comida.tiempo)?.nombre ?? comida.tiempo}
            </p>
          ) : (
            // Cambiar de tiempo es un select nativo: cabe en la línea y en el
            // teléfono abre la ruleta del sistema.
            <select
              value={comida.tiempo}
              aria-label={`Tiempo de comida de ${comida.titulo}`}
              onChange={(e) => {
                const s = slots.find((x) => x.clave === e.target.value);
                if (s) onCambiar({ ...comida, tiempo: s.clave, editadaAMano: true });
              }}
              className="-ml-1 h-11 rounded-lg bg-transparent px-1 text-xs font-medium uppercase tracking-wide text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {slots.map((s) => (
                <option key={s.clave} value={s.clave}>
                  {s.nombre}
                </option>
              ))}
            </select>
          )}
          <p className="text-base font-semibold leading-tight text-foreground">{comida.titulo}</p>
        </div>
        <p className="shrink-0 text-right text-sm tabular-nums text-foreground">
          {formatoKcal(total.kcal)} kcal
          <span className="block text-xs text-muted">P {Math.round(total.proteinaG)} g</span>
        </p>
      </div>

      <ul className="mt-2 flex flex-col gap-0.5">
        {items.map((i) => (
          <li key={i.id} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-foreground">
              {i.nombre}
              {i.cantidad && <span className="text-muted"> · {i.cantidad}</span>}
            </span>
            <span className="shrink-0 tabular-nums text-muted">
              {formatoKcal(macrosDeItem(i, gruposPorClave).kcal)}
            </span>
          </li>
        ))}
        {items.length === 0 && <li className="text-sm text-muted">Sin alimentos: no se registrará.</li>}
      </ul>

      {/* Texto neutro, sin color de alarma: una estimación con poca
          información es un dato a revisar, no un error (§7.4). */}
      {(comida.confianza < 0.5 || comida.supuestos) && (
        <div className="mt-2 flex flex-col gap-0.5 text-xs text-muted">
          {comida.confianza < 0.5 && <p>Estimación con poca información; revisa las cantidades.</p>}
          {comida.supuestos && <p>Supuse: {comida.supuestos.replace(/^supuse\s+/i, "")}</p>}
        </div>
      )}
      {comida.dishId && <p className="mt-2 text-xs text-muted">Receta de tu platillo guardado.</p>}

      {!soloLectura && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-1">
          <button
            type="button"
            onClick={() => setEditando((v) => !v)}
            aria-expanded={editando}
            className="flex h-11 items-center gap-1 text-sm text-muted"
          >
            {editando ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            {editando ? "Listo" : "Editar alimentos"}
          </button>

          {confirmandoQuitar ? (
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => setConfirmandoQuitar(false)} className="h-11 px-2 text-sm text-muted">
                Dejarla
              </button>
              <button type="button" onClick={onQuitar} className="h-11 px-2 text-sm font-medium text-foreground">
                Quitar del borrador
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmandoQuitar(true)}
              className="flex h-11 items-center gap-1 px-1 text-sm text-muted"
            >
              <Trash2 className="size-4" />
              Quitar
            </button>
          )}
        </div>
      )}

      {editando && !soloLectura && (
        <div className="mt-2">
          <EditorPorciones
            porciones={aPorcionesEditables(comida.items, idPorClave)}
            foodGroups={foodGroups}
            foodItems={foodItems}
            onChange={(p) =>
              onCambiar({ ...comida, items: desdePorcionesEditables(p, grupoPorId), editadaAMano: true })
            }
          />
        </div>
      )}
    </li>
  );
}
