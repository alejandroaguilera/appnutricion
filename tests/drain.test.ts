import { beforeEach, describe, expect, it, vi } from "vitest";
import { telefonoNuevo, FECHA, comida, porcion, json } from "./helpers";

async function modulos() {
  const drain = await import("@/lib/sync/drain");
  const outbox = await import("@/lib/db/outbox");
  const mealEntries = await import("@/lib/db/mealEntries");
  return { ...drain, ...outbox, ...mealEntries };
}

beforeEach(() => telefonoNuevo());

// Estas pruebas fijan lo que ya se aprendió a golpes (ESTADO.md, "Historia que
// conviene no repetir"): una cola que se frena entera por un registro roto, o
// que reintenta para siempre algo que nunca va a pasar, pierde datos en silencio.
describe("drainOutbox", () => {
  it("entrega y desencola lo que el servidor acepta", async () => {
    const m = await modulos();
    await m.saveMealEntry(comida("m-1"), [porcion("m-1")], FECHA);
    const fetchMock = vi.fn(async (url: string) => json({ ok: true, url }));
    vi.stubGlobal("fetch", fetchMock);

    const r = await m.drainOutbox();

    expect(r.entregados).toBe(1);
    expect(r.fechasAfectadas).toEqual([FECHA]);
    expect(await m.listOutbox()).toEqual([]);
    expect(fetchMock.mock.calls[0][0]).toContain("/meals/m-1");
  });

  it("un registro que el servidor rechaza con 5xx NO frena a los que vienen detrás", async () => {
    const m = await modulos();
    await m.saveMealEntry(comida("m-roto"), [], FECHA);
    await m.saveMealEntry(comida("m-bueno"), [], FECHA);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => (url.includes("m-roto") ? json({ codigo: "interno" }, 500) : json({ ok: true })))
    );

    const r = await m.drainOutbox();

    expect(r.entregados).toBe(1);
    expect(r.fallidos).toBe(1);
    const cola = await m.listOutbox();
    expect(cola.length).toBe(1);
    expect(cola[0].url).toContain("m-roto");
    // Transitorio: sigue vivo, con espera antes del siguiente intento.
    expect(cola[0].permanentError).toBeNull();
    expect(cola[0].intentos).toBe(1);
    expect(cola[0].nextAttemptAt).toBeGreaterThan(Date.now());
  });

  it("un 4xx se marca como permanente, queda visible y no se reintenta solo", async () => {
    const m = await modulos();
    await m.saveMealEntry(comida("m-invalido"), [], FECHA);
    const fetchMock = vi.fn(async () => json({ error: true, codigo: "validacion" }, 422));
    vi.stubGlobal("fetch", fetchMock);

    await m.drainOutbox();
    await m.drainOutbox();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const errores = await m.listOutboxErrors();
    expect(errores.length).toBe(1);
    expect(errores[0].permanentError).toBe("validacion");
    expect(errores[0].httpStatus).toBe(422);
  });

  it("sin red el registro se queda en la cola para después", async () => {
    const m = await modulos();
    await m.saveMealEntry(comida("m-1"), [], FECHA);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));

    const r = await m.drainOutbox();

    expect(r.fallidos).toBe(1);
    const cola = await m.listOutbox();
    expect(cola.length).toBe(1);
    expect(cola[0].permanentError).toBeNull();
  });

  it("descartar un envío borra también la comida local que lo generó", async () => {
    const m = await modulos();
    await m.saveMealEntry(comida("m-1"), [porcion("m-1")], FECHA);
    const [rec] = await m.listOutbox();

    await m.discardOutboxRecord(rec.seq as number);

    expect(await m.listOutbox()).toEqual([]);
    expect(await m.getMealEntry("m-1")).toBeUndefined();
    expect((await m.getPortionsForMeal("m-1")).length).toBe(0);
  });
});
