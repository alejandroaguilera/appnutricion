"use client";

import { useMemo } from "react";
import { localDayString } from "@/lib/date";
import { useHoyData } from "@/lib/hooks/useHoyData";
import { computeBarras, computeMacros } from "@/lib/nutrition/summary";
import { Screen } from "@/components/shell/Screen";
import { PortionBars } from "@/components/hoy/PortionBars";
import { DayHeader } from "@/components/hoy/DayHeader";
import { DaySlots } from "@/components/hoy/DaySlots";
import { HoySkeleton } from "@/components/hoy/HoySkeleton";
import { WaterCounter } from "@/components/hoy/WaterCounter";
import { WeightTodayCard } from "@/components/hoy/WeightTodayCard";
import { DayNoteField } from "@/components/hoy/DayNoteField";
import { useAhora } from "@/components/hoy/useAhora";

export default function HoyPage() {
  // "Hoy" sigue al reloj: al volver a la app a la mañana siguiente (la PWA
  // queda horas en segundo plano) se muestra el día nuevo, no el de anoche.
  const ahora = useAhora();
  const { loading, fecha, plan, foodGroups, dayLog, meals, applyDayLog } = useHoyData(localDayString(ahora), {
    conCatalogo: false,
  });

  // Barras y macros recorren todas las porciones del día; solo cambian
  // cuando cambian las comidas o el plan, no con cada toque de agua.
  const { barras, macros } = useMemo(() => {
    const allPortions = meals.flatMap((m) => m.portions);
    return {
      barras: computeBarras(plan, foodGroups, allPortions),
      macros: computeMacros(plan, allPortions),
    };
  }, [plan, foodGroups, meals]);

  if (loading) {
    return (
      <Screen>
        <HoySkeleton />
      </Screen>
    );
  }

  return (
    <Screen>
      {/* Macros del día (kcal · P · C · G): cómo voy contra el objetivo y
          cuánto queda para decidir la siguiente comida. */}
      <DayHeader fecha={fecha} macros={macros} nEntradas={meals.length} />

      <DaySlots fecha={fecha} slots={plan?.slots ?? []} meals={meals} />

      {/* Verificación del plan en intercambios SMAE — distinto de los macros
          de arriba: aquí se lee proteína/cereal/grasa/fruta/verdura en
          porciones, no en gramos. */}
      <section className="border-t border-border pt-4">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Porciones</h2>
        <PortionBars barras={barras} />
      </section>

      {/* Agua, peso y nota escriben su DayLog y lo devuelven: se aplica tal
          cual, sin recargar el día completo ni reconciliar con red. La key
          por fecha reinicia los campos locales al pasar la medianoche. */}
      <section key={fecha} className="flex flex-col gap-4 border-t border-border pt-4">
        <WaterCounter fecha={fecha} dayLog={dayLog} objetivoL={plan?.aguaL ?? 3} onChange={applyDayLog} />
        <WeightTodayCard fecha={fecha} dayLog={dayLog} onChange={applyDayLog} />
        <DayNoteField fecha={fecha} dayLog={dayLog} onChange={applyDayLog} />
      </section>
    </Screen>
  );
}
