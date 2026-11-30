import { z } from "zod";
import { aiConfig, xaiChat, AiUnavailableError, type MensajeChat } from "./provider";
import { FOOD_GROUP_CLAVES, itemSchema, limpiar, type FoodGroupClaveIa } from "./schema";
import { matchDishLocal, type DishMatchContext } from "./localMatch";
import {
  SYSTEM_DICTADO,
  construirContextoDictado,
  type SlotContexto,
  type YaRegistradoContexto,
} from "./promptDictado";
import { logEvent } from "@/lib/log";
import type { ProgresoEstimacion } from "./estimatePortions";

// "Dictar el día": el atleta cuenta de un jalón todo lo que comió y el modelo
// arma el borrador de TODAS las comidas del día, preguntando lo que haga falta.
//
// Es sin estado a propósito: el cliente manda en cada turno la conversación
// completa y el borrador vigente (con sus ediciones a mano), y el servidor no
// guarda nada. La conversación vive en IndexedDB y las comidas se registran
// del lado del cliente con `registerMeal`, que es donde se congelan los macros
// (§7.1). Aquí nada se escribe: la confirmación del §3.2 es del atleta.

// ── Lo que manda el cliente ───────────────────────────────────────────────
// `.nullish()` en todo lo opcional, nunca `.nullable()`: un campo omitido no
// debe costar un turno (ver ESTADO.md, «El registro por IA que nunca llegó»).

const itemBorradorEntrada = z.object({
  nombre: z.string().max(120),
  cantidad: z.string().max(80).nullish(),
  grupo: z.enum(FOOD_GROUP_CLAVES),
  porciones: z.number().min(0).max(40),
  kcal: z.number().min(0).max(5000).nullish(),
  proteinaG: z.number().min(0).max(500).nullish(),
  carbosG: z.number().min(0).max(1000).nullish(),
  grasaG: z.number().min(0).max(500).nullish(),
});

const comidaBorradorEntrada = z.object({
  ref: z.string().max(20),
  tiempo: z.string().max(30),
  titulo: z.string().max(120).nullish(),
  items: z.array(itemBorradorEntrada).max(40),
  confianza: z.number().min(0).max(1).nullish(),
  supuestos: z.string().max(600).nullish(),
  textoOriginal: z.string().max(4000).nullish(),
  editadaAMano: z.boolean().nullish(),
});

export const dictadoBodySchema = z.object({
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mensajes: z
    .array(
      z.object({
        rol: z.enum(["usuario", "asistente"]),
        texto: z.string().max(8000),
        // Las preguntas que hizo el modelo en ese turno. Sin ellas no puede
        // saber qué ya preguntó, y la regla de "no repitas una pregunta
        // contestada ni ignorada dos veces" no tendría con qué cumplirse.
        preguntas: z
          .array(z.object({ texto: z.string().max(300), opciones: z.array(z.string().max(120)).max(8).nullish() }))
          .max(8)
          .nullish(),
      })
    )
    .min(1)
    .max(60),
  borrador: z.array(comidaBorradorEntrada).max(20).nullish(),
  yaRegistrado: z
    .array(z.object({ tiempo: z.string().max(40), titulo: z.string().max(200).nullish(), kcal: z.number().nullish() }))
    .max(40)
    .nullish(),
});

export type DictadoBody = z.infer<typeof dictadoBodySchema>;

// ── Lo que devuelve el modelo ─────────────────────────────────────────────

const comidaModelo = z.object({
  ref: z.string().max(20).nullish(),
  tiempo: z.string().max(40).nullish(),
  titulo: z.string().max(80).nullish(),
  platilloCoincidente: z.string().max(200).nullish(),
  items: z.array(itemSchema).max(30).default([]),
  confianza: z.number().min(0).max(1).nullish(),
  supuestos: z.string().max(600).nullish(),
  textoOriginal: z.string().max(4000).nullish(),
});

const preguntaModelo = z.object({
  id: z.string().max(20).nullish(),
  comidaRef: z.string().max(20).nullish(),
  texto: z.string().min(1).max(300),
  opciones: z.array(z.string().max(120)).max(10).default([]),
  multiple: z.boolean().nullish(),
});

const respuestaModelo = z.object({
  mensaje: z.string().max(1200).nullish(),
  comidas: z.array(comidaModelo).max(20).default([]),
  preguntas: z.array(preguntaModelo).max(10).default([]),
});

type RespuestaModelo = z.infer<typeof respuestaModelo>;

export function parseRespuestaDictado(
  texto: string
): { ok: true; respuesta: RespuestaModelo } | { ok: false; issues: string } {
  let json: unknown;
  try {
    json = JSON.parse(limpiar(texto));
  } catch {
    return { ok: false, issues: "la respuesta no es JSON válido" };
  }
  const res = respuestaModelo.safeParse(json);
  if (!res.success) return { ok: false, issues: JSON.stringify(res.error.issues.slice(0, 6)) };
  return { ok: true, respuesta: res.data };
}

// ── Lo que sale hacia el cliente (evento `listo`) ─────────────────────────

export interface ItemDictado {
  nombre: string;
  cantidad: string | null;
  grupo: FoodGroupClaveIa;
  porciones: number;
  kcal: number | null;
  proteinaG: number | null;
  carbosG: number | null;
  grasaG: number | null;
}

export interface ComidaDictada {
  ref: string;
  tiempo: string; // clave de un slot del plan activo, ya verificada
  titulo: string;
  dishId: string | null;
  items: ItemDictado[];
  confianza: number;
  supuestos: string | null;
  textoOriginal: string | null;
}

export interface PreguntaDictada {
  id: string;
  comidaRef: string | null;
  texto: string;
  opciones: string[];
  multiple: boolean;
}

export interface ResultadoDictado {
  mensaje: string;
  comidas: ComidaDictada[];
  preguntas: PreguntaDictada[];
  modelo: string;
  latenciaMs: number;
}

const MAX_PREGUNTAS = 4;
const MAX_OPCIONES = 5;
// "Otro", "no sé"… los pone la UI como campo libre. Si el modelo los manda
// igual, se quitan: dos caminos para lo mismo confunden.
const OPCION_COMODIN = /^(otr[oa]s?|otra cosa|no s[eé]|ninguna?( de las anteriores)?|n\/a)\.?$/i;

function esClaveGrupo(c: string): c is FoodGroupClaveIa {
  return (FOOD_GROUP_CLAVES as readonly string[]).includes(c);
}

// `tiempo` tiene que ser un slot del plan ACTIVO: si no, `registerMeal` no
// tiene a qué colgar la comida. El modelo casi siempre respeta la lista, pero
// cuando no, suele devolver una palabra reconocible ("snack", "almuerzo").
function resolverTiempo(tiempo: string | null | undefined, slots: SlotContexto[]): string {
  const claves = slots.map((s) => s.clave);
  const t = (tiempo ?? "").trim().toLowerCase();
  if (claves.includes(t)) return t;

  const porNombre = slots.find((s) => s.nombre.toLowerCase() === t);
  if (porNombre) return porNombre.clave;

  const primero = (...candidatas: string[]) => candidatas.find((c) => claves.includes(c));
  let elegido: string | undefined;
  if (/desay/.test(t)) elegido = primero("desayuno");
  else if (/post|gym|entren/.test(t)) elegido = primero("post_gym", "snack_pm", "cena");
  else if (/snack|colaci|botana|merienda|tarde/.test(t)) elegido = primero("snack_pm", "snack_am");
  else if (/cena|noche/.test(t)) elegido = primero("cena");
  else if (/almuer|comida|medio/.test(t)) elegido = primero("comida");

  return elegido ?? primero("comida") ?? claves[0] ?? "comida";
}

// Las mismas reglas que `parseEstimacion`, aplicadas en código y no solo en el
// prompt: macros propias solo en `libre` (§7.1), items con porciones > 0, y
// una comida sin items no es una comida.
function normalizarComidas(
  crudas: RespuestaModelo["comidas"],
  slots: SlotContexto[],
  dishes: DishMatchContext[]
): ComidaDictada[] {
  const refsUsadas = new Set<string>();
  const salida: ComidaDictada[] = [];

  for (const c of crudas) {
    let items: ItemDictado[] = c.items
      .filter((i) => i.porciones > 0)
      .map((i) => {
        const libre = i.grupo === "libre";
        return {
          nombre: i.nombre.trim(),
          cantidad: i.cantidad?.trim() || null,
          grupo: i.grupo,
          porciones: i.porciones,
          kcal: libre ? (i.kcal ?? null) : null,
          proteinaG: libre ? (i.proteinaG ?? null) : null,
          carbosG: libre ? (i.carbosG ?? null) : null,
          grasaG: libre ? (i.grasaG ?? null) : null,
        };
      });

    // Un platillo del plan vale lo mismo dictado que tocado: si el modelo dice
    // que la comida ES un platillo guardado, se usa la receta guardada y no su
    // estimación. El prompt le exige hacerlo solo cuando no hubo añadidos (ver
    // ESTADO.md, «El atajo local que inventaba comida»).
    let dishId: string | null = null;
    let titulo = c.titulo?.trim() || "";
    if (c.platilloCoincidente) {
      const match = matchDishLocal(c.platilloCoincidente, dishes, { exigirDescripcionCompleta: false });
      const receta = match?.dish.components.filter((comp) => comp.porciones > 0 && esClaveGrupo(comp.foodGroupClave));
      if (match && receta && receta.length > 0) {
        dishId = match.dish.id;
        titulo = match.dish.nombre;
        items = receta.map((comp) => {
          const libre = comp.foodGroupClave === "libre";
          return {
            nombre: (comp.foodItemNombre ?? comp.foodGroupClave).slice(0, 60),
            cantidad: comp.notaLibre ?? comp.cantidadPorcion ?? null,
            grupo: esClaveGrupo(comp.foodGroupClave) ? comp.foodGroupClave : "libre",
            porciones: comp.porciones,
            kcal: libre ? comp.kcalPorPorcion : null,
            proteinaG: libre ? comp.proteinaGPorPorcion : null,
            carbosG: libre ? comp.carbosGPorPorcion : null,
            grasaG: libre ? comp.grasaGPorPorcion : null,
          };
        });
      }
    }

    if (items.length === 0) continue;

    let ref = c.ref?.trim() || "";
    if (!ref || refsUsadas.has(ref)) {
      let n = salida.length + 1;
      while (refsUsadas.has(`c${n}`)) n++;
      ref = `c${n}`;
    }
    refsUsadas.add(ref);

    salida.push({
      ref,
      tiempo: resolverTiempo(c.tiempo, slots),
      titulo: (titulo || items.map((i) => i.nombre).join(", ")).slice(0, 60),
      dishId,
      items,
      confianza: dishId ? Math.max(c.confianza ?? 0.9, 0.9) : (c.confianza ?? 0.6),
      supuestos: dishId ? null : c.supuestos?.trim() || null,
      textoOriginal: c.textoOriginal?.trim() || null,
    });
  }

  return salida;
}

function normalizarPreguntas(crudas: RespuestaModelo["preguntas"], comidas: ComidaDictada[]): PreguntaDictada[] {
  const refs = new Set(comidas.map((c) => c.ref));
  const ids = new Set<string>();
  return crudas.slice(0, MAX_PREGUNTAS).map((p, i) => {
    let id = p.id?.trim() || `q${i + 1}`;
    if (ids.has(id)) id = `q${i + 1}_${ids.size}`;
    ids.add(id);
    const opciones = [...new Set(p.opciones.map((o) => o.trim()).filter((o) => o && !OPCION_COMODIN.test(o)))];
    return {
      id,
      comidaRef: p.comidaRef && refs.has(p.comidaRef) ? p.comidaRef : null,
      texto: p.texto.trim(),
      opciones: opciones.slice(0, MAX_OPCIONES),
      multiple: Boolean(p.multiple),
    };
  });
}

// El historial que ve el modelo. Sus respuestas anteriores van como JSON con
// el mensaje y las preguntas que hizo —no con las comidas, que viajan aparte y
// al día en el BORRADOR VIGENTE—, para que sepa qué ya preguntó.
function historialParaModelo(mensajes: DictadoBody["mensajes"]): MensajeChat[] {
  return mensajes.map((m) =>
    m.rol === "usuario"
      ? { role: "user", content: m.texto }
      : {
          role: "assistant",
          content: JSON.stringify({
            mensaje: m.texto,
            preguntas: (m.preguntas ?? []).map((p) => ({ texto: p.texto, opciones: p.opciones ?? [] })),
          }),
        }
  );
}

export async function dictarDia(input: {
  body: DictadoBody;
  slots: SlotContexto[];
  dishes: DishMatchContext[];
  hoy: string;
  horaLocal: string;
  onProgreso?: (p: ProgresoEstimacion) => void;
}): Promise<ResultadoDictado> {
  const inicio = Date.now();
  const cfg = aiConfig();
  if (!cfg.habilitado || !cfg.modelo) throw new AiUnavailableError("sin_llave");
  const modelo = cfg.modelo;

  const { body } = input;
  const borradorPrevio = body.borrador ?? [];
  const yaRegistrado: YaRegistradoContexto[] = (body.yaRegistrado ?? []).map((r) => ({
    tiempo: r.tiempo,
    titulo: r.titulo ?? null,
    kcal: r.kcal ?? null,
  }));

  const system =
    SYSTEM_DICTADO +
    "\n\n— — —\n\n" +
    construirContextoDictado({
      fecha: body.fecha,
      hoy: input.hoy,
      horaLocal: input.horaLocal,
      slots: input.slots,
      dishes: input.dishes,
      yaRegistrado,
      borrador: borradorPrevio.map((c) => ({
        ref: c.ref,
        tiempo: c.tiempo,
        titulo: c.titulo ?? null,
        editadaAMano: Boolean(c.editadaAMano),
        confianza: c.confianza ?? null,
        supuestos: c.supuestos ?? null,
        textoOriginal: c.textoOriginal ?? null,
        items: c.items.map((i) => ({
          nombre: i.nombre,
          cantidad: i.cantidad ?? null,
          grupo: i.grupo,
          porciones: i.porciones,
          ...(i.grupo === "libre" ? { kcal: i.kcal, proteinaG: i.proteinaG, carbosG: i.carbosG, grasaG: i.grasaG } : {}),
        })),
      })),
    });

  const mensajes = historialParaModelo(body.mensajes);

  // Holgado a propósito: `grok-4.5` gasta sus tokens de razonamiento del MISMO
  // presupuesto que el JSON, y aquí el JSON es el día entero (varias comidas,
  // sus items, preguntas). Un `truncado` no se puede reparar, solo repetir.
  const maxTokens = 6000;

  input.onProgreso?.({ tipo: "fase", fase: "modelo" });
  const onDelta = input.onProgreso
    ? (d: { razonamiento?: string }) => {
        if (d.razonamiento) input.onProgreso?.({ tipo: "razon", texto: d.razonamiento });
      }
    : undefined;

  const res = await xaiChat({ modelo, system, mensajes, maxTokens, formatoJson: true, onDelta });
  let parsed = parseRespuestaDictado(res.contenido);

  // Un solo viaje de reparación, como en `estimatePortions`.
  if (!parsed.ok) {
    logEvent("dictado_reparando_json", { issues: parsed.issues });
    input.onProgreso?.({ tipo: "fase", fase: "reparando" });
    const reintento = await xaiChat({
      modelo,
      system,
      mensajes: [
        ...mensajes,
        { role: "assistant", content: res.contenido.slice(0, 4000) },
        {
          role: "user",
          content:
            `Tu respuesta anterior no cumple el esquema (${parsed.issues}). ` +
            `Responde SOLO el JSON corregido y completo, con todas las comidas del día, sin comentarios.`,
        },
      ],
      maxTokens,
      formatoJson: true,
      onDelta,
    });
    parsed = parseRespuestaDictado(reintento.contenido);
    if (!parsed.ok) throw new AiUnavailableError("parseo", parsed.issues);
  }

  const comidas = normalizarComidas(parsed.respuesta.comidas, input.slots, input.dishes);
  const preguntas = normalizarPreguntas(parsed.respuesta.preguntas, comidas);

  // Un JSON válido no es una estimación válida. Sin borrador previo, una
  // respuesta sin comidas ni preguntas es el modelo contestando a ciegas
  // (ver ESTADO.md, «Los fallos que se disfrazaban de otra cosa»): se trata
  // como fallo y el cliente ofrece reintentar, con el dictado intacto.
  if (borradorPrevio.length === 0 && comidas.length === 0 && preguntas.length === 0) {
    logEvent("dictado_vacio", { turnos: body.mensajes.length });
    throw new AiUnavailableError("parseo", "respuesta sin comidas ni preguntas");
  }

  const mensaje =
    parsed.respuesta.mensaje?.trim() ||
    (comidas.length > 0
      ? `Armé ${comidas.length} ${comidas.length === 1 ? "comida" : "comidas"}. Revísalas antes de registrar.`
      : "¿Me cuentas un poco más de lo que comiste?");

  logEvent("dictado_ok", {
    turnos: body.mensajes.length,
    comidas: comidas.length,
    preguntas: preguntas.length,
    conPlatillo: comidas.filter((c) => c.dishId).length,
    ms: Date.now() - inicio,
  });

  return { mensaje, comidas, preguntas, modelo, latenciaMs: Date.now() - inicio };
}
