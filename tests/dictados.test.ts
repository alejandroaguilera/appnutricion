import { expect, it, vi } from "vitest";
import { comida, FECHA, telefonoNuevo } from "./helpers";

it("elimina la conversación y su texto, y conserva la comida registrada", async () => {
  telefonoNuevo();
  const removeItem = vi.fn();
  vi.stubGlobal("localStorage", { removeItem });
  const { crearDictado, eliminarDictado, getDictado, mutarDictado } = await import("@/lib/db/dictados");
  const db = await (await import("@/lib/db/indexeddb")).getDB();
  await db.put("mealEntries", comida("c"));
  await crearDictado("d", FECHA);
  await mutarDictado("d", d => ({ ...d, estado: "registrada", mealEntryIds: ["c"] }));
  await eliminarDictado("d");
  expect(await getDictado("d")).toBeUndefined();
  expect(removeItem).toHaveBeenCalledWith("appnutricion:dictado:d:texto");
  expect(await db.get("mealEntries", "c")).toBeDefined();
});

it("impide borrar mientras sigue en curso una operación de la conversación", async () => {
  telefonoNuevo();
  const { crearDictado, eliminarDictado, conDictadoLibre, getDictado } = await import("@/lib/db/dictados");
  await crearDictado("d", FECHA);
  await conDictadoLibre("d", async () => {
    await expect(eliminarDictado("d")).rejects.toThrow("Conversación en uso");
  });
  expect(await getDictado("d")).toBeDefined();
});
