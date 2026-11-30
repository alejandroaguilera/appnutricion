"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { localDayString } from "@/lib/date";
import { reconcileDay } from "@/lib/sync/reconcile";
import {
  getCachedPlan,
  getCachedFoodGroups,
  getCachedCatalog,
  EVENTO_PLAN_ACTUALIZADO,
} from "@/lib/db/catalogSync";
import { getDayLogByFecha } from "@/lib/db/dayLogs";
import { getMealEntriesForDay, getPortionsForMeal } from "@/lib/db/mealEntries";
import type {
  PlanRecord,
  FoodGroupRecord,
  FoodItemRecord,
  DayLogRecord,
  MealEntryRecord,
  MealEntryPortionRecord,
} from "@/lib/db/types";

export interface MealWithPortions {
  entry: MealEntryRecord;
  portions: MealEntryPortionRecord[];
}

export interface HoyData {
  loading: boolean;
  fecha: string;
  plan: PlanRecord | null;
  foodGroups: FoodGroupRecord[];
  // El catálogo ya estaba en IndexedDB pero ninguna pantalla lo tenía en la
  // mano; sin él el editor no puede decir cuánto vale una porción.
  foodItems: FoodItemRecord[];
  dayLog: DayLogRecord | null;
  meals: MealWithPortions[];
  refresh: () => Promise<void>;
  // Agua, peso y nota ya devuelven el DayLog que escribieron en IndexedDB.
  // Antes cada toque de "+250 ml" relanzaba la carga completa (reconciliar
  // con red, releer plan, grupos, el catálogo entero, el día y cada comida)
  // para mostrar un número que el componente ya tenía en la mano.
  applyDayLog: (record: DayLogRecord) => void;
}

interface Estado {
  fecha: string;
  plan: PlanRecord | null;
  foodGroups: FoodGroupRecord[];
  foodItems: FoodItemRecord[];
  dayLog: DayLogRecord | null;
  meals: MealWithPortions[];
}

interface CargaEnCurso {
  fecha: string;
  repetir: boolean;
  promesa: Promise<void>;
}

async function leerDia(fecha: string, conCatalogo: boolean): Promise<Estado> {
  await reconcileDay(fecha);

  const [plan, foodGroups, foodItems, dayLogRecord] = await Promise.all([
    getCachedPlan(),
    getCachedFoodGroups(),
    conCatalogo ? getCachedCatalog() : SIN_ITEMS,
    getDayLogByFecha(fecha),
  ]);

  let meals: MealWithPortions[] = [];
  if (dayLogRecord) {
    const entries = await getMealEntriesForDay(dayLogRecord.id);
    meals = await Promise.all(
      entries.map(async (entry) => ({ entry, portions: await getPortionsForMeal(entry.id) }))
    );
  }

  return { fecha, plan, foodGroups, foodItems, dayLog: dayLogRecord ?? null, meals };
}

// Estado completo de la pantalla Hoy: reconcilia con el servidor (§5.4) y
// siempre termina leyendo de IndexedDB, para que la pantalla funcione igual
// online y offline.
//
// Todo el día se publica en un solo setState: antes eran seis, y el primer
// render pintaba el plan nuevo con las comidas viejas. Las cargas no se
// enciman: si llega otro disparador (foco + `online` llegan juntos al volver
// de un túnel) mientras una corre, se marca para repetir una sola vez al
// terminar, en vez de lanzar otra reconciliación en paralelo. Y una carga de
// otra fecha que termina tarde ya no pisa a la actual (historial navegando
// entre días).
//
// `conCatalogo: false` omite leer el catálogo SMAE completo (cientos de
// filas) en cada carga y en cada regreso a la app: Hoy y el detalle de un día
// no lo usan; solo el registro y el editor de una comida.
export function useHoyData(
  fecha: string = localDayString(),
  { conCatalogo = true }: { conCatalogo?: boolean } = {}
): HoyData {
  const [estado, setEstado] = useState<Estado | null>(null);
  const generacion = useRef(0);
  const enCurso = useRef<CargaEnCurso | null>(null);

  const load = useCallback((): Promise<void> => {
    const actual = enCurso.current;
    if (actual && actual.fecha === fecha) {
      actual.repetir = true;
      return actual.promesa;
    }

    const gen = ++generacion.current;
    const carga: CargaEnCurso = { fecha, repetir: false, promesa: Promise.resolve() };
    enCurso.current = carga;

    carga.promesa = (async () => {
      try {
        do {
          carga.repetir = false;
          const datos = await leerDia(fecha, conCatalogo);
          if (gen !== generacion.current) return;
          setEstado(datos);
        } while (carga.repetir);
      } finally {
        if (enCurso.current === carga) enCurso.current = null;
      }
    })();
    return carga.promesa;
  }, [fecha, conCatalogo]);

  const applyDayLog = useCallback(
    (record: DayLogRecord) => {
      setEstado((e) => (e && e.fecha === fecha ? { ...e, dayLog: record } : e));
      // Una carga que ya había leído el DayLog anterior lo pisaría al
      // terminar; se le pide una vuelta más (sin red: la reconciliación
      // recién hecha sigue fresca).
      if (enCurso.current?.fecha === fecha) enCurso.current.repetir = true;
    },
    [fecha]
  );

  useEffect(() => {
    // `load` no hace setState de forma síncrona: el primero ocurre tras el
    // await de la reconciliación.
    void load();
  }, [load]);

  // Reconciliar al recuperar el foco y al reconectar (§5.4.3) — es como
  // aparece en la app lo que se registró por Telegram mientras estaba cerrada.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") void load();
    };
    // El plan llegó o cambió después de que esta pantalla ya lo había leído.
    const alCambiarPlan = () => void load();
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alVolver);
    window.addEventListener(EVENTO_PLAN_ACTUALIZADO, alCambiarPlan);
    return () => {
      document.removeEventListener("visibilitychange", alVolver);
      window.removeEventListener("online", alVolver);
      window.removeEventListener(EVENTO_PLAN_ACTUALIZADO, alCambiarPlan);
    };
  }, [load]);

  // Mientras no haya datos de ESTA fecha se reporta cargando: al cambiar de
  // día no se muestran por un instante las comidas del anterior.
  const vigente = estado && estado.fecha === fecha ? estado : null;

  return {
    loading: vigente === null,
    fecha,
    plan: vigente?.plan ?? null,
    foodGroups: vigente?.foodGroups ?? SIN_GRUPOS,
    foodItems: vigente?.foodItems ?? SIN_ITEMS,
    dayLog: vigente?.dayLog ?? null,
    meals: vigente?.meals ?? SIN_COMIDAS,
    refresh: load,
    applyDayLog,
  };
}

// Referencias estables para el estado vacío: un `[]` nuevo en cada render
// invalida cualquier useMemo que dependa de ellos.
const SIN_GRUPOS: FoodGroupRecord[] = [];
const SIN_ITEMS: FoodItemRecord[] = [];
const SIN_COMIDAS: MealWithPortions[] = [];
