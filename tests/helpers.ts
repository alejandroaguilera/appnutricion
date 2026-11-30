// `auto` define los globales que `idb` espera (IDBRequest, IDBDatabase…).
import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { vi } from "vitest";
import type { DayLogRecord, MealEntryRecord, MealEntryPortionRecord } from "@/lib/db/types";

// Cada prueba arranca con un teléfono recién instalado: IndexedDB vacío y los
// módulos sin estado (la conexión a la base y las reconciliaciones en curso
// viven en variables de módulo).
export function telefonoNuevo(): void {
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.stubGlobal("indexedDB", new IDBFactory());
}

export const FECHA = "2026-11-30";
export const DIA_ID = "11111111-1111-4111-8111-111111111111";

export function dia(parche: Partial<DayLogRecord> = {}): DayLogRecord {
  return {
    id: DIA_ID,
    fecha: FECHA,
    pesoCorporalKg: null,
    aguaMl: null,
    notas: null,
    animo1a5: null,
    hambre1a5: null,
    cerradoEn: null,
    revision: 1,
    ...parche,
  };
}

export function comida(id: string, parche: Partial<MealEntryRecord> = {}): MealEntryRecord {
  return {
    id,
    dayLogId: DIA_ID,
    planMealSlotId: null,
    clave: "comida",
    horaRegistro: new Date("2026-11-30T19:00:00.000Z"),
    dishId: null,
    titulo: "Tacos",
    textoLibre: null,
    fueraDeCasa: false,
    notas: null,
    version: 1,
    origen: "app",
    estadoClasificacion: "clasificado",
    confianzaIa: null,
    fotoPrincipalId: null,
    archivadoEn: null,
    actualizadoEn: new Date("2026-11-30T19:00:00.000Z"),
    ...parche,
  };
}

export function porcion(mealEntryId: string, kcal = 100): MealEntryPortionRecord {
  return {
    id: `p-${mealEntryId}`,
    mealEntryId,
    foodGroupId: "g-cereal",
    foodGroupClave: "cereal",
    foodItemId: null,
    nombre: "tortilla",
    cantidad: "1 pieza",
    orden: 0,
    porciones: 1,
    kcal,
    proteinaG: 2,
    carbosG: 15,
    grasaG: 0,
  };
}

// Lo que el servidor manda de una comida: fechas como ISO y porciones dentro.
export function comidaDeServidor(m: MealEntryRecord, portions: MealEntryPortionRecord[] = []) {
  return {
    ...m,
    horaRegistro: m.horaRegistro.toISOString(),
    actualizadoEn: m.actualizadoEn.toISOString(),
    archivadoEn: m.archivadoEn ? m.archivadoEn.toISOString() : null,
    portions,
  };
}

export function respuestaDia(
  dayLog: DayLogRecord,
  meals: ReturnType<typeof comidaDeServidor>[] = [],
  revision = dayLog.revision
) {
  return { fecha: dayLog.fecha, revision, dayLog: { ...dayLog, revision }, meals };
}

export function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Una promesa que se resuelve a mano: sirve para dejar una petición "en el
// aire" y hacer que pasen cosas en el teléfono mientras tanto.
export function diferida<T>() {
  let resolver!: (v: T) => void;
  const promesa = new Promise<T>((r) => (resolver = r));
  return { promesa, resolver };
}
