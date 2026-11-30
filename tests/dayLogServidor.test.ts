import { beforeEach, describe, expect, it, vi } from "vitest";

// El servidor, con la base simulada: solo interesa qué decide escribir.
const filas = new Map<string, Record<string, unknown>>();
const update = vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
  const fila = [...filas.values()].find((f) => f.id === where.id) as Record<string, unknown>;
  Object.assign(fila, data, { revision: (fila.revision as number) + 1 });
  return fila;
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    dayLog: {
      findUnique: vi.fn(async ({ where }: { where: { fecha: Date } }) => filas.get(where.fecha.toISOString()) ?? null),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> & { fecha: Date } }) => {
        filas.set(data.fecha.toISOString(), data);
        return data;
      }),
      update,
    },
  },
}));

const ID_TELEFONO = "22222222-2222-4222-8222-222222222222";
const ID_SERVIDOR = "33333333-3333-4333-8333-333333333333";
const CLAVE = new Date("2026-11-30T00:00:00.000Z").toISOString();

const cuerpo = (parche: Record<string, unknown> = {}) => ({
  id: ID_TELEFONO,
  fecha: "2026-11-30",
  pesoCorporalKg: null,
  aguaMl: null,
  notas: null,
  animo1a5: null,
  hambre1a5: null,
  cerradoEn: null,
  ...parche,
});

beforeEach(() => {
  filas.clear();
  update.mockClear();
});

describe("upsertDayLog", () => {
  it("el PUT de nacimiento crea el día si no existe", async () => {
    const { upsertDayLog } = await import("@/lib/services/dayLog");

    const r = await upsertDayLog(cuerpo({ soloCrear: true }));

    expect(r.idCanonico).toBe(ID_TELEFONO);
    expect(filas.size).toBe(1);
  });

  it("el PUT de nacimiento NO borra el agua que Telegram ya había guardado", async () => {
    const { upsertDayLog } = await import("@/lib/services/dayLog");
    filas.set(CLAVE, { id: ID_SERVIDOR, fecha: new Date(CLAVE), aguaMl: 750, pesoCorporalKg: 84.2, revision: 3 });

    const r = await upsertDayLog(cuerpo({ soloCrear: true }));

    expect(update).not.toHaveBeenCalled();
    expect(filas.get(CLAVE)?.aguaMl).toBe(750);
    // Y le dice al teléfono cuál es el id del día, para que lo adopte.
    expect(r.idCanonico).toBe(ID_SERVIDOR);
    expect(r.reasignado).toBe(true);
  });

  it("un cambio real del atleta sí se aplica sobre el día existente", async () => {
    const { upsertDayLog } = await import("@/lib/services/dayLog");
    filas.set(CLAVE, { id: ID_SERVIDOR, fecha: new Date(CLAVE), aguaMl: 750, revision: 3 });

    await upsertDayLog(cuerpo({ aguaMl: 1000 }));

    expect(filas.get(CLAVE)?.aguaMl).toBe(1000);
    expect(filas.get(CLAVE)?.revision).toBe(4);
  });
});
