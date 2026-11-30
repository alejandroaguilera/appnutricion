"use client";

import { useEffect, useMemo, useState } from "react";
import { EliminarDictado } from "./EliminarDictado";
import Link from "next/link";
import { ChevronRight, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Screen } from "@/components/shell/Screen";
import { listarDictados } from "@/lib/db/dictados";
import { getCachedFoodGroups } from "@/lib/db/catalogSync";
import { esRegistrable, fechaLarga, formatoKcal, macrosDeBorrador } from "./borrador";
import type { DictadoRecord, FoodGroupRecord } from "@/lib/db/types";

// Lista de conversaciones de "Dictar el día", la más reciente primero. Viven
// solo en este teléfono (IndexedDB); las comidas que salen de ellas sí se
// sincronizan como cualquier otra.
export function ListaDictados() {
  const [dictados, setDictados] = useState<DictadoRecord[] | null>(null);
  const [foodGroups, setFoodGroups] = useState<FoodGroupRecord[]>([]);

  useEffect(() => {
    void Promise.all([listarDictados(), getCachedFoodGroups()])
      .then(([d, g]) => {
        setDictados(d);
        setFoodGroups(g);
      })
      .catch(() => setDictados([]));
  }, []);

  const gruposPorClave = useMemo(() => new Map(foodGroups.map((g) => [g.clave, g])), [foodGroups]);

  return (
    <Screen>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-foreground">Dictar el día</h1>
        <p className="text-sm text-muted">
          Dicta de un jalón todo lo que comiste; la IA arma cada comida y tú confirmas.
        </p>
      </header>

      <Button asChild size="lg" className="w-full">
        <Link href="/dictar/nueva">
          <Mic />
          Nueva conversación
        </Link>
      </Button>

      {dictados === null ? (
        <p className="text-sm text-muted">Cargando…</p>
      ) : dictados.length === 0 ? (
        <p className="text-sm text-muted">
          Aún no hay conversaciones. Abre una, cuéntale lo que comiste como te salga, y registra todas las
          comidas del día con un toque.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-surface">
          {dictados.map((d) => {
            const comidas = d.estado === "registrada" ? d.mealEntryIds.length : (d.borrador ?? []).filter(esRegistrable).length;
            const kcal = macrosDeBorrador(
              d.estado === "registrada" ? (d.borrador ?? []).filter((c) => c.mealEntryId) : d.borrador,
              gruposPorClave
            ).kcal;
            const primerMensaje = d.mensajes.find((m) => m.rol === "usuario")?.texto;
            const resumen =
              comidas > 0
                ? `${comidas} ${comidas === 1 ? "comida" : "comidas"} · ${formatoKcal(kcal)} kcal`
                : primerMensaje
                  ? primerMensaje
                  : "Sin dictar todavía";
            return (
              <li key={d.id} className="flex flex-wrap items-center pr-2">
                <Link href={`/dictar/${d.id}`} className="flex min-w-36 flex-1 min-h-16 items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                      <span className="inline-block first-letter:uppercase">{fechaLarga(d.fecha)}</span>
                      <span className="text-xs font-normal text-muted">
                        {d.estado === "registrada" ? "· Registrada" : "· Abierta"}
                      </span>
                    </p>
                    <p className="truncate text-xs text-muted">{resumen}</p>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted" />
                </Link>
                <EliminarDictado id={d.id} registrada={d.estado === "registrada"} alEliminar={() => setDictados(prev => prev?.filter(x => x.id !== d.id) ?? [])} />
              </li>
            );
          })}
        </ul>
      )}
    </Screen>
  );
}
