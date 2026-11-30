import { macrosDePorcion, type GroupMacros } from "@/lib/nutrition/groups";
import { normalize } from "@/lib/text";
import type { ComidaDictada, DictadoBody, PreguntaDictada } from "@/lib/ai/dictado";
import type { PorcionEditable } from "@/components/registrar/EditorPorciones";
import type { RegisterPortionInput } from "@/lib/logic/registerMeal";
import type {
  ComidaBorrador,
  DictadoRecord,
  FoodGroupRecord,
  ItemBorrador,
  MensajeDictado,
  PlanMealSlotClave,
  PreguntaDictado,
} from "@/lib/db/types";

// Conversión entre las tres formas del borrador: la que devuelve el servidor
// (`ComidaDictada`), la que se guarda en IndexedDB (`ComidaBorrador`) y la que
// entiende el editor (`PorcionEditable`). Las macros se calculan siempre aquí,
// en cliente, con `macrosDePorcion` y los `foodGroups` locales: es el mismo
// cálculo que va a congelar `registerMeal`, así que lo que el atleta ve en el
// borrador es exactamente lo que se registra.

const CERO: GroupMacros = { kcal: 0, proteinaG: 0, carbosG: 0, grasaG: 0 };

export function sumar(a: GroupMacros, b: GroupMacros): GroupMacros {
  return {
    kcal: a.kcal + b.kcal,
    proteinaG: a.proteinaG + b.proteinaG,
    carbosG: a.carbosG + b.carbosG,
    grasaG: a.grasaG + b.grasaG,
  };
}

export function macrosDeItem(item: ItemBorrador, grupos: Map<string, FoodGroupRecord>): GroupMacros {
  const g = grupos.get(item.grupo);
  return g ? macrosDePorcion(g, item.porciones, item) : CERO;
}

/** `grupos` indexado por clave. */
export function macrosDeComida(c: ComidaBorrador, grupos: Map<string, FoodGroupRecord>): GroupMacros {
  return c.items.reduce((acc, i) => sumar(acc, macrosDeItem(i, grupos)), CERO);
}

export function macrosDeBorrador(b: ComidaBorrador[] | null, grupos: Map<string, FoodGroupRecord>): GroupMacros {
  return (b ?? []).reduce((acc, c) => sumar(acc, macrosDeComida(c, grupos)), CERO);
}

/** Una comida cuenta para registrar si le queda al menos un alimento con porciones. */
export function esRegistrable(c: ComidaBorrador): boolean {
  return c.items.some((i) => i.porciones > 0);
}

// El modelo devuelve el borrador COMPLETO en cada turno, sin ids de cliente.
// Se conservan los de antes (y el enlace al catálogo que el atleta hizo a mano)
// cuando la comida y el alimento siguen siendo los mismos: sin esto, cada turno
// rompería el `key` de React de cada renglón y perdería los enlaces.
export function desdeRespuesta(
  comidas: ComidaDictada[],
  previo: ComidaBorrador[] | null,
  clavesValidas: Set<string>,
  respaldo: PlanMealSlotClave
): ComidaBorrador[] {
  const previas = new Map((previo ?? []).map((c) => [c.ref, c]));
  return comidas.map((c) => {
    const antes = previas.get(c.ref);
    const usados = new Set<string>();
    const items: ItemBorrador[] = c.items.map((i) => {
      const igual = antes?.items.find(
        (a) => !usados.has(a.id) && a.grupo === i.grupo && normalize(a.nombre) === normalize(i.nombre)
      );
      if (igual) usados.add(igual.id);
      return {
        id: igual?.id ?? crypto.randomUUID(),
        nombre: i.nombre,
        cantidad: i.cantidad,
        grupo: i.grupo,
        porciones: i.porciones,
        foodItemId: igual?.foodItemId ?? null,
        kcal: i.kcal,
        proteinaG: i.proteinaG,
        carbosG: i.carbosG,
        grasaG: i.grasaG,
      };
    });
    return {
      ref: c.ref,
      tiempo: esClaveSlot(c.tiempo, clavesValidas) ? c.tiempo : respaldo,
      titulo: c.titulo,
      dishId: c.dishId,
      items,
      confianza: c.confianza,
      supuestos: c.supuestos,
      textoOriginal: c.textoOriginal,
      editadaAMano: antes?.editadaAMano ?? false,
      mealEntryId: null,
    };
  });
}

function esClaveSlot(t: string, validas: Set<string>): t is PlanMealSlotClave {
  return validas.has(t);
}

export function preguntasDesdeRespuesta(p: PreguntaDictada[]): PreguntaDictado[] {
  return p.map((q) => ({ id: q.id, comidaRef: q.comidaRef, texto: q.texto, opciones: q.opciones, multiple: q.multiple }));
}

// El cuerpo del turno. Tipado contra el esquema del servidor y sin ningún `as`:
// si falta un campo, que lo diga el compilador y no un 422 en el teléfono
// (ver ESTADO.md, «El registro por IA que nunca llegó»).
export function cuerpoDelTurno(
  d: DictadoRecord,
  yaRegistrado: NonNullable<DictadoBody["yaRegistrado"]>
): DictadoBody {
  return {
    fecha: d.fecha,
    mensajes: d.mensajes.map((m) => ({
      rol: m.rol,
      texto: m.texto,
      preguntas: m.preguntas?.map((p) => ({ texto: p.texto, opciones: p.opciones })) ?? null,
    })),
    borrador: (d.borrador ?? []).map((c) => ({
      ref: c.ref,
      tiempo: c.tiempo,
      titulo: c.titulo,
      confianza: c.confianza,
      supuestos: c.supuestos,
      textoOriginal: c.textoOriginal,
      editadaAMano: c.editadaAMano,
      items: c.items
        .filter((i) => i.porciones > 0)
        .map((i) => ({
          nombre: i.nombre.slice(0, 120),
          cantidad: i.cantidad?.slice(0, 80) ?? null,
          grupo: i.grupo,
          porciones: i.porciones,
          kcal: i.kcal ?? null,
          proteinaG: i.proteinaG ?? null,
          carbosG: i.carbosG ?? null,
          grasaG: i.grasaG ?? null,
        })),
    })),
    yaRegistrado,
  };
}

// ── Editor ────────────────────────────────────────────────────────────────

export function aPorcionesEditables(items: ItemBorrador[], idPorClave: Map<string, string>): PorcionEditable[] {
  return items
    .filter((i) => idPorClave.has(i.grupo))
    .map((i) => ({
      id: i.id,
      foodGroupId: idPorClave.get(i.grupo) ?? "",
      foodItemId: i.foodItemId,
      nombre: i.nombre,
      cantidad: i.cantidad,
      porciones: i.porciones,
      kcal: i.kcal,
      proteinaG: i.proteinaG,
      carbosG: i.carbosG,
      grasaG: i.grasaG,
    }));
}

export function desdePorcionesEditables(
  porciones: PorcionEditable[],
  grupoPorId: Map<string, FoodGroupRecord>
): ItemBorrador[] {
  const items: ItemBorrador[] = [];
  for (const p of porciones) {
    const g = grupoPorId.get(p.foodGroupId);
    if (!g) continue;
    items.push({
      id: p.id,
      nombre: p.nombre ?? g.nombre,
      cantidad: p.cantidad,
      grupo: g.clave,
      porciones: p.porciones,
      foodItemId: p.foodItemId,
      kcal: p.kcal ?? null,
      proteinaG: p.proteinaG ?? null,
      carbosG: p.carbosG ?? null,
      grasaG: p.grasaG ?? null,
    });
  }
  return items;
}

// `foodItemId` SIEMPRE presente (null si no se enlazó): `JSON.stringify` tira
// las claves `undefined`, y un campo ausente le costó al atleta un registro
// entero. Mismo armado que `ConfirmarEstimacion`.
export function portionsInputDe(c: ComidaBorrador, idPorClave: Map<string, string>): RegisterPortionInput[] {
  const salida: RegisterPortionInput[] = [];
  for (const i of c.items) {
    const foodGroupId = idPorClave.get(i.grupo);
    if (!foodGroupId || i.porciones <= 0) continue;
    salida.push({
      foodGroupId,
      foodItemId: i.foodItemId ?? null,
      porciones: i.porciones,
      nombre: i.nombre,
      cantidad: i.cantidad,
      kcal: i.kcal ?? null,
      proteinaG: i.proteinaG ?? null,
      carbosG: i.carbosG ?? null,
      grasaG: i.grasaG ?? null,
    });
  }
  return salida;
}

// ── Preguntas ─────────────────────────────────────────────────────────────

export interface RespuestaPregunta {
  seleccion: string[];
  libre: string;
}

// Las respuestas viajan como un turno de texto legible, el mismo que verá el
// atleta en su burbuja: «¿Cuántas tortillas? → 2».
export function formatearRespuestas(
  preguntas: PreguntaDictado[],
  respuestas: Record<string, RespuestaPregunta>
): string {
  const lineas: string[] = [];
  for (const p of preguntas) {
    const r = respuestas[p.id];
    if (!r) continue;
    const partes = [...r.seleccion];
    const libre = r.libre.trim();
    if (libre) partes.push(libre);
    if (partes.length === 0) continue;
    lineas.push(`${p.texto} → ${partes.join(", ")}`);
  }
  return lineas.join("\n");
}

export function hayRespuestas(respuestas: Record<string, RespuestaPregunta>): boolean {
  return Object.values(respuestas).some((r) => r.seleccion.length > 0 || r.libre.trim().length > 0);
}

/** El último mensaje del atleta que aún espera respuesta (falló o la pestaña murió). */
export function mensajeSinRespuesta(d: DictadoRecord): MensajeDictado | null {
  const ultimo = d.mensajes[d.mensajes.length - 1];
  return ultimo && ultimo.rol === "usuario" ? ultimo : null;
}

// ── Textos ────────────────────────────────────────────────────────────────

export function fechaLarga(fecha: string): string {
  return new Date(`${fecha}T12:00:00`).toLocaleDateString("es-MX", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

export function formatoKcal(n: number): string {
  return Math.round(n).toLocaleString("es-MX");
}
