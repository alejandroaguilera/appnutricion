import { getDB } from "./indexeddb";
import type { DictadoRecord } from "./types";

// Conversaciones de "Dictar el día". Solo locales: no hay outbox ni tabla en
// el servidor (decisión deliberada — evita una migración en un contenedor sin
// shell). Lo que tiene que sobrevivir son las comidas, y esas se registran por
// `registerMeal` y se sincronizan como cualquier otra.
//
// Regla de durabilidad: TODO cambio de la conversación se escribe aquí antes
// de depender de la red. El mensaje del atleta se guarda antes de llamar al
// modelo, y el borrador en cuanto llega (ver ESTADO.md, «La comida que se
// perdía mientras el modelo pensaba»).

export async function getDictado(id: string): Promise<DictadoRecord | undefined> {
  const db = await getDB();
  return db.get("dictados", id);
}

/** Más reciente primero. */
export async function listarDictados(): Promise<DictadoRecord[]> {
  const db = await getDB();
  const todos = await db.getAllFromIndex("dictados", "by-actualizadoEn");
  return todos.reverse();
}

// Idempotente: si el id ya existe (un doble montaje, un "atrás" que vuelve a
// `/dictar/nueva`), devuelve la que hay en vez de pisarla.
export async function crearDictado(id: string, fecha: string): Promise<DictadoRecord> {
  const db = await getDB();
  const tx = db.transaction("dictados", "readwrite");
  const existente = await tx.store.get(id);
  if (existente) {
    await tx.done;
    return existente;
  }
  const ahora = new Date();
  const record: DictadoRecord = {
    id,
    fecha,
    estado: "abierta",
    mensajes: [],
    borrador: null,
    mealEntryIds: [],
    registrandoDesde: null,
    creadoEn: ahora,
    actualizadoEn: ahora,
  };
  await tx.store.put(record);
  await tx.done;
  return record;
}

// Leer-modificar-escribir en UNA transacción. Dos cambios seguidos (el borrador
// que llega mientras el atleta edita una tarjeta) no pueden pisarse partiendo
// de una copia rancia en estado de React: cada uno parte de lo que está en disco.
//
// `cambio` debe ser síncrona: una transacción de IndexedDB se cierra sola en
// cuanto se le deja sin peticiones pendientes durante un `await` ajeno.
export async function mutarDictado(
  id: string,
  cambio: (actual: DictadoRecord) => DictadoRecord
): Promise<DictadoRecord> {
  const db = await getDB();
  const tx = db.transaction("dictados", "readwrite");
  const actual = await tx.store.get(id);
  if (!actual) {
    await tx.done;
    throw new Error(`Dictado no encontrado: ${id}`);
  }
  const siguiente: DictadoRecord = { ...cambio(actual), id: actual.id, actualizadoEn: new Date() };
  await tx.store.put(siguiente);
  await tx.done;
  return siguiente;
}

const dictadosEnUso = new Set<string>();

// El bloqueo Web Locks se comparte entre pestañas y se libera al cerrar la página.
export async function conDictadoLibre(id: string, accion: () => Promise<void>) {
  if (!navigator.locks) {
    if (dictadosEnUso.has(id)) throw new Error("Conversación en uso");
    dictadosEnUso.add(id);
    try {
      await accion();
    } finally {
      dictadosEnUso.delete(id);
    }
    return;
  }
  await navigator.locks.request(`dictado:${id}`, { ifAvailable: true }, async bloqueo => {
    if (bloqueo) await accion();
    else throw new Error("Conversación en uso");
  });
}

export async function eliminarDictado(id: string) {
  await conDictadoLibre(id, async () => {
    const db = await getDB();
    await db.delete("dictados", id);
    try {
      localStorage.removeItem(`appnutricion:dictado:${id}:texto`);
    } catch {
      // El navegador puede impedir el acceso al almacenamiento del borrador.
    }
  });
}
