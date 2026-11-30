import { getDB } from "@/lib/db/indexeddb";
import { repointDayLog } from "@/lib/db/repair";
import { toDayLogRecord, toMealEntryRecord, toPortionRecord, toFechaKey } from "@/lib/db/mappers";
import { listOutbox, newOutboxRecord } from "@/lib/db/outbox";
import { toWire as mealToWire } from "@/lib/db/mealEntries";
import { notifySyncStatusChanged } from "./client";
import type { DayLogRecord, OutboxRecord } from "@/lib/db/types";

export interface ReconcileResult {
  fecha: string;
  revision: number;
  agregadas: number;
  actualizadas: number;
  podadas: number;
  /** Comidas locales que el servidor no conocía y se volvieron a encolar. */
  reenviadas: number;
  idDiaAdoptado: string | null;
  estado: "ok" | "sin_cambios" | "sin_red";
}

const FRESCURA_MS = 5_000;

// Reconciliación multi-escritor (§5.4). El servidor es autoritativo para el
// CONJUNTO de entradas de un día; el cliente nunca manda "el día completo",
// solo entradas individuales por UUID, y aquí las fusiona de vuelta.
//
// Reemplaza a hydrateDay, que esparcía el objeto del servidor sobre las filas
// locales y así corrompió el índice `by-fecha` — de ahí salió la pérdida de
// registros. Ahora todo lo que entra pasa por los mappers.
export function reconcileDay(
  fecha: string,
  opts: { force?: boolean } = {}
): Promise<ReconcileResult> {
  const clave = toFechaKey(fecha);

  const actual = enCurso.get(clave);
  if (actual) {
    // Quien no fuerza se conforma con la que ya va en camino: al abrir la app
    // AppInit y la pantalla piden el mismo día a la vez, y eran dos peticiones
    // y dos transacciones encimadas.
    if (!opts.force) return actual;

    // Quien fuerza viene de un cambio recién hecho (la cola acaba de entregar
    // algo) y la que va en camino pudo haber salido ANTES de ese cambio:
    // se espera a que termine y se pregunta otra vez. Varias forzadas que
    // coinciden comparten esa única repetición.
    const yaEnCola = enCola.get(clave);
    if (yaEnCola) return yaEnCola;
    const siguiente = actual
      .catch(() => undefined)
      .then(() => {
        enCola.delete(clave);
        return lanzar(clave, opts);
      });
    enCola.set(clave, siguiente);
    return siguiente;
  }

  return lanzar(clave, opts);
}

const enCurso = new Map<string, Promise<ReconcileResult>>();
const enCola = new Map<string, Promise<ReconcileResult>>();

function lanzar(clave: string, opts: { force?: boolean }): Promise<ReconcileResult> {
  const promesa = reconciliar(clave, opts).finally(() => {
    if (enCurso.get(clave) === promesa) enCurso.delete(clave);
  });
  enCurso.set(clave, promesa);
  return promesa;
}

// ── Qué hay pendiente de enviar ───────────────────────────────────────────
// Lo pendiente es intocable: lo local todavía no le ha llegado al servidor.

function comidasPendientes(cola: OutboxRecord[]): string[] {
  return cola
    .map((r) => r.url.match(/\/meals\/([^/?]+)/)?.[1])
    .filter((x): x is string => Boolean(x));
}

const CAMPOS_DEL_ATLETA = ["aguaMl", "pesoCorporalKg", "notas", "animo1a5", "hambre1a5", "cerradoEn"] as const;

// ¿Hay un cambio del atleta al DÍA (agua, peso, nota) esperando salir?
//
// El PUT con el que nace un día no cuenta: `ensureDayLog` lo encola vacío al
// registrar la primera comida, y si contara, un día recién creado en el
// teléfono taparía con nulos el agua que ya se había mandado por Telegram.
// Se reconoce por la marca `soloCrear`, o —para lo encolado antes de que
// existiera la marca— por venir con todos los campos vacíos.
function hayCambioDelDiaPendiente(cola: OutboxRecord[], clave: string): boolean {
  return cola.some((r) => {
    if (/\/meals\//.test(r.url) || !/^\/api\/days\/[^/?]+$/.test(r.url)) return false;
    const cuerpo = r.body as (Record<string, unknown> & { fecha?: string; soloCrear?: boolean }) | null;
    if (!cuerpo || typeof cuerpo !== "object" || cuerpo.fecha !== clave) return false;
    if (cuerpo.soloCrear) return false;
    return CAMPOS_DEL_ATLETA.some((c) => cuerpo[c] !== null && cuerpo[c] !== undefined);
  });
}

async function reconciliar(clave: string, opts: { force?: boolean }): Promise<ReconcileResult> {
  const base: ReconcileResult = {
    fecha: clave,
    revision: 0,
    agregadas: 0,
    actualizadas: 0,
    podadas: 0,
    reenviadas: 0,
    idDiaAdoptado: null,
    estado: "sin_cambios",
  };

  const db = await getDB();
  const estadoPrevio = await db.get("syncState", `day:${clave}`);
  const revisionVista = estadoPrevio?.revision ?? 0;

  if (!opts.force && estadoPrevio && Date.now() - estadoPrevio.ultimaSyncEn < FRESCURA_MS) {
    return { ...base, revision: revisionVista };
  }

  // La cola se mira ANTES de preguntar y otra vez al volver. La respuesta es
  // una foto del servidor tomada en algún momento del viaje: si la cola
  // entregó algo mientras tanto, ese algo ya no está pendiente pero la foto
  // puede no traerlo todavía. Con una sola mirada (la de después) una comida
  // recién entregada se borraba del teléfono, y el agua recién enviada
  // retrocedía — y el siguiente toque de "+250 ml" partía del valor viejo.
  const colaAntes = await listOutbox();

  let data: {
    fecha: string | null;
    revision: number;
    sinCambios?: boolean;
    dayLog?: Record<string, unknown> | null;
    meals?: Record<string, unknown>[];
  };
  try {
    const res = await fetch(`/api/days/${clave}?desde_revision=${revisionVista}`);
    if (!res.ok) return { ...base, estado: "sin_red" };
    data = await res.json();
  } catch {
    return { ...base, estado: "sin_red" }; // sin red: IndexedDB sigue sirviendo
  }

  if (data.sinCambios) {
    await db.put("syncState", { revision: data.revision, ultimaSyncEn: Date.now() }, `day:${clave}`);
    return { ...base, revision: data.revision };
  }

  if (!data.dayLog) {
    await db.put("syncState", { revision: 0, ultimaSyncEn: Date.now() }, `day:${clave}`);
    return { ...base, estado: "ok" };
  }

  // Las comidas con escritura pendiente son intocables: lo local todavía no
  // le ha llegado al servidor, así que su ausencia en la respuesta no
  // significa "borrada", significa "aún no la conozco".
  const colaDespues = await listOutbox();
  const pendientes = new Set([...comidasPendientes(colaAntes), ...comidasPendientes(colaDespues)]);
  const diaPendiente =
    hayCambioDelDiaPendiente(colaAntes, clave) || hayCambioDelDiaPendiente(colaDespues, clave);

  const servidor = toDayLogRecord(data.dayLog);
  const meals = data.meals ?? [];

  const tx = db.transaction(
    ["dayLogs", "mealEntries", "mealEntryPortions", "outbox", "syncState"],
    "readwrite"
  );
  const diasStore = tx.objectStore("dayLogs");
  const mealsStore = tx.objectStore("mealEntries");
  const portionsStore = tx.objectStore("mealEntryPortions");

  // 1 — adoptar el id canónico del día si el local es otro (§5.4: el servidor
  // manda). Reusa la misma primitiva que la reparación v2.
  const local = await diasStore.index("by-fecha").get(clave);
  if (local && local.id !== servidor.id) {
    await repointDayLog(tx, local.id, servidor.id);
    await diasStore.delete(local.id);
    base.idDiaAdoptado = servidor.id;
  }

  // El servidor manda en la identidad del día (id, revisión). En agua, peso y
  // nota manda también… salvo que el atleta tenga un cambio esperando salir:
  // entonces lo local es lo más nuevo que existe y pisarlo lo retrocede. Peor
  // que verse raro: el siguiente cambio partiría del valor viejo y, al
  // enviarse, borraría el anterior para siempre.
  const dia: DayLogRecord =
    local && diaPendiente
      ? {
          ...servidor,
          aguaMl: local.aguaMl,
          pesoCorporalKg: local.pesoCorporalKg,
          notas: local.notas,
          animo1a5: local.animo1a5,
          hambre1a5: local.hambre1a5,
          cerradoEn: local.cerradoEn,
        }
      : servidor;
  await diasStore.put(dia);

  // 2 — fusionar entrada por entrada, por UUID.
  const vistas = new Set<string>();
  for (const crudo of meals) {
    const entrada = toMealEntryRecord(crudo);
    vistas.add(entrada.id);

    if (entrada.archivadoEn) {
      if (!pendientes.has(entrada.id)) {
        await mealsStore.delete(entrada.id);
        for (const k of await portionsStore.index("by-mealEntryId").getAllKeys(entrada.id)) {
          await portionsStore.delete(k);
        }
        base.podadas++;
      }
      continue;
    }

    const existente = await mealsStore.get(entrada.id);

    // Conflicto real: gana `actualizadoEn` más reciente (§5.4.5). Si la
    // versión local es la más nueva se conserva y su PUT ya está encolado.
    if (existente && existente.actualizadoEn.getTime() > entrada.actualizadoEn.getTime()) {
      continue;
    }

    await mealsStore.put(entrada);
    if (existente) base.actualizadas++;
    else base.agregadas++;

    for (const k of await portionsStore.index("by-mealEntryId").getAllKeys(entrada.id)) {
      await portionsStore.delete(k);
    }
    for (const p of (crudo.portions as Record<string, unknown>[] | undefined) ?? []) {
      await portionsStore.put(toPortionRecord(p, entrada.id));
    }
  }

  // 3 — comidas locales de este día que el servidor no mencionó y que no
  // tienen escritura pendiente. El servidor devuelve el día ENTERO, borradas
  // incluidas (los borrados son lógicos), así que "no la mencionó" solo puede
  // significar una cosa: nunca le llegó.
  //
  // Antes se borraban aquí como "fantasmas", residuo de cuando la cola se
  // atoraba. Esa regla contradecía la primera de todas —nunca se descarta un
  // registro— y además era el final silencioso de cualquier bug que perdiera
  // una fila de la cola. Ahora se vuelven a encolar: el PUT es idempotente por
  // UUID, así que en el peor caso se manda dos veces lo mismo.
  const outboxStore = tx.objectStore("outbox");
  for (const local of await mealsStore.index("by-dayLogId").getAll(servidor.id)) {
    if (vistas.has(local.id) || pendientes.has(local.id)) continue;

    // Borrada en el teléfono y desconocida para el servidor: no hay nada que
    // conservar ni que avisar.
    if (local.archivadoEn) {
      await mealsStore.delete(local.id);
      for (const k of await portionsStore.index("by-mealEntryId").getAllKeys(local.id)) {
        await portionsStore.delete(k);
      }
      base.podadas++;
      continue;
    }

    const porciones = await portionsStore.index("by-mealEntryId").getAll(local.id);
    await outboxStore.add(
      newOutboxRecord(
        "PUT",
        `/api/days/${servidor.id}/meals/${local.id}`,
        mealToWire({ ...local, dayLogId: servidor.id }, porciones, clave)
      )
    );
    base.reenviadas++;
  }

  await tx
    .objectStore("syncState")
    .put({ revision: data.revision, ultimaSyncEn: Date.now() }, `day:${clave}`);
  await tx.done;

  if (base.idDiaAdoptado || base.reenviadas > 0) notifySyncStatusChanged();

  return { ...base, revision: data.revision, estado: "ok" };
}

// Siempre forzada: se usa justo después de que la cola entregó algo, para
// bajar lo que el servidor decidió (id canónico del día, revisión).
export async function reconcileDays(fechas: string[]): Promise<void> {
  for (const f of fechas) {
    await reconcileDay(f, { force: true });
  }
}
