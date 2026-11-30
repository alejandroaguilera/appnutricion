// Formas del lado del cliente que reflejan los modelos de Prisma en IndexedDB.
// Fechas reales (horaRegistro, actualizadoEn, cerradoEn) viajan como Date
// nativo (IndexedDB soporta structured-clone de Date); se serializan a ISO
// solo al salir por la red (ver toWire() en cada helper de lib/db/*.ts).
// `fecha` de DayLog es un string "YYYY-MM-DD" — es la clave natural de
// búsqueda/orden y evita cualquier ambigüedad de huso horario.

export type PlanMealSlotClave = "desayuno" | "snack_am" | "comida" | "snack_pm" | "post_gym" | "cena";
export type FoodGroupClave =
  | "verdura"
  | "fruta"
  | "cereal"
  | "leguminosa"
  | "aoa_muy_bajo"
  | "aoa_bajo"
  | "aoa_moderado"
  | "grasa_sin_proteina"
  | "grasa_con_proteina"
  | "leche"
  | "libre";
export type TipoComida = "desayuno" | "comida" | "cena" | "snack";
export type OrigenMealEntry = "app" | "telegram" | "import";

// ── Catálogo y plan: espejo de solo lectura, hidratado desde el servidor.
// Los platillos del plan también. Los que el atleta guarda (`creadoPorUsuario`)
// nacen aquí y se sincronizan con PUT; la hidratación los fusiona, no los pisa.

export interface FoodGroupRecord {
  id: string;
  clave: FoodGroupClave;
  nombre: string;
  orden: number;
  color: string;
  kcal: number;
  proteinaG: number;
  carbosG: number;
  grasaG: number;
}

export interface FoodItemRecord {
  id: string;
  foodGroupId: string;
  nombre: string;
  alias: string[];
  cantidadPorcion: string;
  cantidadGramos: number | null;
  esFavorito: boolean;
  creadoPorUsuario: boolean;
}

export interface DishComponentRecord {
  id: string;
  dishId: string;
  foodItemId: string | null;
  foodGroupId: string;
  porciones: number;
  notaLibre: string | null;
  // Tasa por una porción. Solo tiene sentido en `libre`; en el resto es null
  // y el registro recalcula con el SMAE.
  kcalPorPorcion: number | null;
  proteinaGPorPorcion: number | null;
  carbosGPorPorcion: number | null;
  grasaGPorPorcion: number | null;
  foodGroup: { clave: FoodGroupClave };
  foodItem: { nombre: string; cantidadPorcion: string } | null;
}

export interface DishRecord {
  id: string;
  nombre: string;
  alias: string[];
  tipoComida: TipoComida[];
  vecesUsado: number;
  // false = menú de la nutrióloga. true = comida que el atleta guardó.
  creadoPorUsuario: boolean;
  archivadoEn: Date | null;
  actualizadoEn: Date;
  components: DishComponentRecord[];
}

export interface PlanSlotTargetRecord {
  id: string;
  planMealSlotId: string;
  foodGroupId: string;
  porciones: number;
  foodGroup: { clave: FoodGroupClave; nombre: string };
}

export interface PlanSlotRecord {
  id: string;
  clave: PlanMealSlotClave;
  nombre: string;
  orden: number;
  horaSugerida: string;
  esOpcional: boolean;
  targets: PlanSlotTargetRecord[];
}

export interface PlanTargetRecord {
  id: string;
  foodGroupId: string;
  porcionesDia: number;
  foodGroup: { clave: FoodGroupClave; nombre: string };
}

export interface PlanRecord {
  id: string;
  nombre: string;
  kcalObjetivo: number;
  proteinaG: number;
  carbosG: number;
  grasaG: number;
  fibraG: number;
  aguaL: number;
  targets: PlanTargetRecord[];
  slots: PlanSlotRecord[];
}

// ── Registro: nace con UUID v4 en el cliente (§0.3, §4). ─────────────────

export interface DayLogRecord {
  id: string; // UUID v4 de cliente
  fecha: string; // "YYYY-MM-DD"
  pesoCorporalKg: number | null;
  aguaMl: number | null;
  notas: string | null;
  animo1a5: number | null;
  hambre1a5: number | null;
  cerradoEn: Date | null;
  revision: number;
}

export type EstadoClasificacion = "clasificado" | "pendiente" | "fallido";

export interface MealEntryRecord {
  id: string; // UUID v4 de cliente
  dayLogId: string;
  planMealSlotId: string | null;
  clave: PlanMealSlotClave;
  horaRegistro: Date;
  dishId: string | null;
  titulo: string | null; // encabezado del renglón (estilo caltrack)
  textoLibre: string | null;
  fueraDeCasa: boolean;
  notas: string | null;
  version: number;
  origen: OrigenMealEntry;
  estadoClasificacion: EstadoClasificacion;
  confianzaIa: number | null;
  fotoPrincipalId: string | null;
  archivadoEn: Date | null; // borrado lógico (§5.4.4)
  actualizadoEn: Date; // base de la reconciliación (§5.4.5)
}

export interface MealEntryPortionRecord {
  id: string; // UUID v4 de cliente
  mealEntryId: string;
  foodGroupId: string;
  foodGroupClave: FoodGroupClave | null; // denormalizada, sobrevive un resembrado
  foodItemId: string | null;
  nombre: string | null; // "Pechuga de pollo"
  cantidad: string | null; // "150 g", "2 piezas"
  orden: number;
  porciones: number;
  kcal: number;
  proteinaG: number;
  carbosG: number;
  grasaG: number;
}

// ── Outbox: mismo shape que appgym. ───────────────────────────────────────

export type OutboxMethod = "PUT" | "DELETE" | "POST";

export interface OutboxRecord {
  seq?: number; // autoIncrement, define el orden de drenado
  eventId: string; // uuid, clave de idempotencia que se le hace eco al servidor
  method: OutboxMethod;
  url: string;
  body: unknown;
  timestampCliente: number; // epoch ms
  intentos: number;
  nextAttemptAt: number; // epoch ms
  permanentError: string | null;
  // Diagnóstico mostrable: sin esto, un fallo de sync era invisible tanto
  // para el atleta como para quien depura.
  ultimoIntentoEn: number | null;
  httpStatus: number | null;
  ultimoError: string | null;
}

// Estado de sincronización por día: hasta qué `revision` del servidor se ha
// fusionado (§5.4.3) y cuándo fue la última consulta.
export interface SyncStateRecord {
  revision: number;
  ultimaSyncEn: number;
  // Solo en la clave "buildReintento": el build en el que ya se dio una
  // segunda oportunidad a los errores permanentes.
  build?: string;
}

// ── Dictar el día: conversaciones con la IA (solo IndexedDB, v3). ─────────
// No hay tabla en Postgres a propósito: una migración en un contenedor sin
// shell es un riesgo que no paga una conversación. Lo que sí llega al servidor
// son las comidas que se registran desde ella, por el camino normal.

/** Un alimento del borrador. Las macros propias solo cuentan en `libre`. */
export interface ItemBorrador {
  id: string;
  nombre: string;
  cantidad: string | null;
  grupo: FoodGroupClave;
  porciones: number;
  /** Si el atleta lo enlazó al catálogo desde el editor. */
  foodItemId: string | null;
  kcal?: number | null;
  proteinaG?: number | null;
  carbosG?: number | null;
  grasaG?: number | null;
}

export interface ComidaBorrador {
  /** Identificador estable dentro de la conversación ("c1"); lo usan las preguntas. */
  ref: string;
  tiempo: PlanMealSlotClave;
  titulo: string;
  /** Platillo guardado al que corresponde, resuelto por el servidor. */
  dishId: string | null;
  items: ItemBorrador[];
  confianza: number;
  supuestos: string | null;
  /** El fragmento del dictado que describe esta comida. */
  textoOriginal: string | null;
  /** El atleta la tocó a mano: el modelo debe respetarla tal cual. */
  editadaAMano: boolean;
  /** La comida ya registrada a partir de ésta. Es lo que evita registrarla dos veces. */
  mealEntryId: string | null;
}

export interface PreguntaDictado {
  id: string;
  comidaRef: string | null;
  texto: string;
  opciones: string[];
  multiple: boolean;
}

export interface MensajeDictado {
  id: string;
  rol: "usuario" | "asistente";
  texto: string;
  creadoEn: Date;
  preguntas?: PreguntaDictado[];
  /** Motivo legible si la respuesta a este mensaje falló; se puede reintentar. */
  error?: string | null;
}

export type EstadoDictado = "abierta" | "registrada";

export interface DictadoRecord {
  id: string; // UUID v4 de cliente
  fecha: string; // "YYYY-MM-DD" — el día dictado, no el de creación
  estado: EstadoDictado;
  mensajes: MensajeDictado[];
  borrador: ComidaBorrador[] | null;
  /** Comidas creadas al registrar. Es lo que hace idempotente el botón. */
  mealEntryIds: string[];
  /**
   * Cuándo empezó el intento de registro. Si la pestaña muere entre crear una
   * comida y anotar su id aquí, al reintentar se busca la comida creada desde
   * entonces en vez de crear otra.
   */
  registrandoDesde: Date | null;
  creadoEn: Date;
  actualizadoEn: Date;
}
