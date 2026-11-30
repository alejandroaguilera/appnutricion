import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  telefonoNuevo,
  FECHA,
  DIA_ID,
  dia,
  comida,
  porcion,
  comidaDeServidor,
  respuestaDia,
  json,
  diferida,
} from "./helpers";

async function modulos() {
  const reconcile = await import("@/lib/sync/reconcile");
  const dayLogs = await import("@/lib/db/dayLogs");
  const mealEntries = await import("@/lib/db/mealEntries");
  const outbox = await import("@/lib/db/outbox");
  const { getDB } = await import("@/lib/db/indexeddb");
  return { ...reconcile, ...dayLogs, ...mealEntries, ...outbox, getDB };
}

// Deja el teléfono con el día ya sincronizado (sin nada pendiente de enviar).
async function sembrarDiaSincronizado(m: Awaited<ReturnType<typeof modulos>>, parche = {}) {
  const db = await m.getDB();
  await db.put("dayLogs", dia(parche));
}

beforeEach(() => telefonoNuevo());

describe("reconcileDay — peticiones", () => {
  it("dos reconciliaciones simultáneas de la misma fecha hacen UNA sola petición", async () => {
    const m = await modulos();
    const fetchMock = vi.fn(async () => json(respuestaDia(dia())));
    vi.stubGlobal("fetch", fetchMock);

    await Promise.all([m.reconcileDay(FECHA), m.reconcileDay(FECHA)]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("una forzada que llega con otra en curso espera y vuelve a preguntar (la que iba en curso puede traer datos viejos)", async () => {
    const m = await modulos();
    const primera = diferida<Response>();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => primera.promesa)
      .mockImplementation(async () => json(respuestaDia(dia({ aguaMl: 750 }), [], 2)));
    vi.stubGlobal("fetch", fetchMock);

    const a = m.reconcileDay(FECHA);
    const b = m.reconcileDay(FECHA, { force: true });
    const c = m.reconcileDay(FECHA, { force: true });
    primera.resolver(json(respuestaDia(dia({ aguaMl: 500 }))));
    await Promise.all([a, b, c]);

    // Una en curso + UNA repetición compartida por las dos forzadas.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect((await m.getDayLogByFecha(FECHA))?.aguaMl).toBe(750);
  });

  it("sin red no toca nada local", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m, { aguaMl: 500 });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("sin red"))));

    const r = await m.reconcileDay(FECHA);

    expect(r.estado).toBe("sin_red");
    expect((await m.getDayLogByFecha(FECHA))?.aguaMl).toBe(500);
  });
});

describe("reconcileDay — agua, peso y nota del día", () => {
  it("sin nada pendiente, manda el servidor (así llega lo de Telegram)", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m, { aguaMl: 250 });
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia({ aguaMl: 750 }), [], 2))));

    await m.reconcileDay(FECHA);

    expect((await m.getDayLogByFecha(FECHA))?.aguaMl).toBe(750);
  });

  it("con un cambio del día pendiente de enviar, NO se pisa con lo del servidor", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m, { aguaMl: 250 });
    // El atleta suma agua sin señal: queda escrito local y encolado.
    await m.updateDayLogField(FECHA, { aguaMl: 500, notas: "día de pierna" });
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia({ aguaMl: 250 }), [], 2))));

    await m.reconcileDay(FECHA, { force: true });

    const local = await m.getDayLogByFecha(FECHA);
    expect(local?.aguaMl).toBe(500);
    expect(local?.notas).toBe("día de pierna");
    // La revisión sí se adopta: es del servidor, no del atleta.
    expect(local?.revision).toBe(2);
  });

  it("el cambio que se entregó MIENTRAS la respuesta venía en camino tampoco se pisa", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m, { aguaMl: 250 });
    await m.updateDayLogField(FECHA, { aguaMl: 500 });

    const enVuelo = diferida<Response>();
    vi.stubGlobal("fetch", vi.fn(() => enVuelo.promesa));
    const reconciliando = m.reconcileDay(FECHA, { force: true });

    // Mientras tanto la cola entrega el PUT y lo desencola. La respuesta que
    // viene en camino se tomó ANTES de ese PUT: trae el agua vieja.
    await new Promise((r) => setTimeout(r, 10));
    for (const rec of await m.listOutbox()) await m.removeOutboxRecord(rec.seq as number);
    enVuelo.resolver(json(respuestaDia(dia({ aguaMl: 250 }), [], 2)));
    await reconciliando;

    expect((await m.getDayLogByFecha(FECHA))?.aguaMl).toBe(500);
  });

  it("el PUT con el que nace un día (vacío) no cuenta como cambio del atleta: lo del servidor entra", async () => {
    const m = await modulos();
    // Día creado local al registrar una comida sin haber reconciliado.
    const creado = await m.ensureDayLog(FECHA);
    expect((await m.listOutbox()).length).toBe(1);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(respuestaDia(dia({ id: creado.id, aguaMl: 750, pesoCorporalKg: 84.2 }), [], 3)))
    );

    await m.reconcileDay(FECHA, { force: true });

    const local = await m.getDayLogByFecha(FECHA);
    expect(local?.aguaMl).toBe(750);
    expect(local?.pesoCorporalKg).toBe(84.2);
  });

  it("adopta el id del día que decidió el servidor y conserva el cambio pendiente", async () => {
    const m = await modulos();
    const local = await m.updateDayLogField(FECHA, { aguaMl: 500 });
    expect(local.id).not.toBe(DIA_ID);
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia({ aguaMl: null }), [], 2))));

    const r = await m.reconcileDay(FECHA, { force: true });

    expect(r.idDiaAdoptado).toBe(DIA_ID);
    const despues = await m.getDayLogByFecha(FECHA);
    expect(despues?.id).toBe(DIA_ID);
    expect(despues?.aguaMl).toBe(500);
    // Y lo pendiente ya apunta al id canónico.
    expect((await m.listOutbox()).every((r) => r.url === `/api/days/${DIA_ID}`)).toBe(true);
  });
});

describe("reconcileDay — comidas", () => {
  it("una comida local que el servidor no conoce NO se borra: se vuelve a encolar", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    const db = await m.getDB();
    // Comida local sin escritura pendiente (su fila de outbox ya no está).
    await db.put("mealEntries", comida("m-huerfana"));
    await db.put("mealEntryPortions", porcion("m-huerfana"));
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia(), [], 2))));

    const r = await m.reconcileDay(FECHA);

    expect(await m.getMealEntry("m-huerfana")).toBeDefined();
    expect((await m.getPortionsForMeal("m-huerfana")).length).toBe(1);
    expect(r.podadas).toBe(0);
    expect(r.reenviadas).toBe(1);

    const cola = await m.listOutbox();
    expect(cola.length).toBe(1);
    expect(cola[0].url).toBe(`/api/days/${DIA_ID}/meals/m-huerfana`);
    const cuerpo = cola[0].body as { fecha: string; portions: unknown[]; titulo: string };
    expect(cuerpo.fecha).toBe(FECHA);
    expect(cuerpo.portions.length).toBe(1);
    expect(cuerpo.titulo).toBe("Tacos");
  });

  it("no la reencola dos veces si la primera sigue en la cola", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    const db = await m.getDB();
    await db.put("mealEntries", comida("m-huerfana"));
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia(), [], 2))));

    await m.reconcileDay(FECHA, { force: true });
    await m.reconcileDay(FECHA, { force: true });

    expect((await m.listOutbox()).length).toBe(1);
  });

  it("una comida recién entregada no se borra aunque la respuesta (vieja) no la traiga", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    await m.saveMealEntry(comida("m-nueva"), [porcion("m-nueva")], FECHA);

    const enVuelo = diferida<Response>();
    vi.stubGlobal("fetch", vi.fn(() => enVuelo.promesa));
    const reconciliando = m.reconcileDay(FECHA, { force: true });
    await new Promise((r) => setTimeout(r, 10));
    for (const rec of await m.listOutbox()) await m.removeOutboxRecord(rec.seq as number);
    enVuelo.resolver(json(respuestaDia(dia(), [], 2)));
    await reconciliando;

    expect(await m.getMealEntry("m-nueva")).toBeDefined();
    expect((await m.getPortionsForMeal("m-nueva")).length).toBe(1);
  });

  it("lo que el servidor marca como borrado sí desaparece del teléfono", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    const db = await m.getDB();
    await db.put("mealEntries", comida("m-borrada"));
    await db.put("mealEntryPortions", porcion("m-borrada"));
    const archivada = comidaDeServidor(comida("m-borrada", { archivadoEn: new Date("2026-11-30T20:00:00Z") }));
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia(), [archivada], 2))));

    const r = await m.reconcileDay(FECHA);

    expect(await m.getMealEntry("m-borrada")).toBeUndefined();
    expect((await m.getPortionsForMeal("m-borrada")).length).toBe(0);
    expect(r.podadas).toBe(1);
  });

  it("…salvo que el teléfono tenga una edición de esa comida pendiente de enviar", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    await m.saveMealEntry(comida("m-editada"), [porcion("m-editada")], FECHA);
    const archivada = comidaDeServidor(comida("m-editada", { archivadoEn: new Date("2026-11-30T20:00:00Z") }));
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia(), [archivada], 2))));

    await m.reconcileDay(FECHA);

    expect(await m.getMealEntry("m-editada")).toBeDefined();
  });

  it("llega lo registrado por otro lado (Telegram) con sus porciones", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    const deTelegram = comidaDeServidor(comida("m-tg", { origen: "telegram", titulo: "Torta" }), [porcion("m-tg", 300)]);
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia(), [deTelegram], 2))));

    const r = await m.reconcileDay(FECHA);

    expect(r.agregadas).toBe(1);
    expect((await m.getMealEntry("m-tg"))?.titulo).toBe("Torta");
    expect((await m.getPortionsForMeal("m-tg"))[0].kcal).toBe(300);
  });

  it("en conflicto gana la versión más reciente: la local nueva se conserva, la del servidor nueva entra", async () => {
    const m = await modulos();
    await sembrarDiaSincronizado(m);
    const db = await m.getDB();
    await db.put("mealEntries", comida("m-a", { titulo: "local nueva", actualizadoEn: new Date("2026-11-30T21:00:00Z") }));
    await db.put("mealEntries", comida("m-b", { titulo: "local vieja", actualizadoEn: new Date("2026-11-30T18:00:00Z") }));
    const servidor = [
      comidaDeServidor(comida("m-a", { titulo: "servidor vieja", actualizadoEn: new Date("2026-11-30T20:00:00Z") })),
      comidaDeServidor(comida("m-b", { titulo: "servidor nueva", actualizadoEn: new Date("2026-11-30T20:00:00Z") })),
    ];
    vi.stubGlobal("fetch", vi.fn(async () => json(respuestaDia(dia(), servidor, 2))));

    await m.reconcileDay(FECHA);

    expect((await m.getMealEntry("m-a"))?.titulo).toBe("local nueva");
    expect((await m.getMealEntry("m-b"))?.titulo).toBe("servidor nueva");
  });
});
