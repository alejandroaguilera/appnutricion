import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withRoute, jsonError } from "@/lib/http/route";
import { dictarDia, dictadoBodySchema } from "@/lib/ai/dictado";
import { loadDishContext } from "@/lib/ai/dishContext";
import { AiUnavailableError, MOTIVO_LEGIBLE } from "@/lib/ai/provider";
import { fechaDeRegistro, localDayString } from "@/lib/date";
import { logEvent, newErrorId, errorInfo } from "@/lib/log";

// "Dictar el día", servido como `text/event-stream` con la misma estructura
// que `/api/estimate/stream`: mismos headers, mismos eventos, misma razón de
// existir (un turno tarda 20-60 s y sin bytes en vuelo la conexión parece
// colgada para el proxy, para el navegador y para quien mira).
//
// Sin estado y SIN ESCRIBIR NADA. El cliente manda la conversación completa y
// el borrador vigente en cada turno; la conversación vive en IndexedDB y ya
// estaba guardada ANTES de llamar aquí, así que si esta conexión se cae a la
// mitad el dictado sigue en el teléfono con un botón de reintentar.
//
// Body: { fecha, mensajes: [{ rol, texto, preguntas? }], borrador?, yaRegistrado? }
//
// Eventos:
//   fase   {fase}                                      — "modelo" | "reparando"
//   razon  {texto}                                     — trozo del razonamiento
//   listo  {mensaje, comidas, preguntas, modelo, latenciaMs}
//   sin_ia {causa, motivo}                             — la IA no está o falló
//   falla  {errorId}                                   — error interno, en bitácora
export const POST = withRoute<unknown>("dictado.stream", async (req: NextRequest) => {
  const json = await req.json().catch(() => null);
  if (!json || typeof json !== "object") return jsonError(400, "payload_invalido");

  // Todo lo que puede fallar con un código HTTP honesto va ANTES de abrir el
  // stream: después el status ya quedó en 200. Un ZodError aquí sale como 422
  // por `withRoute`, y el cliente no lo reintenta en bucle.
  const body = dictadoBodySchema.parse(json);

  const ultimo = body.mensajes[body.mensajes.length - 1];
  if (ultimo.rol !== "usuario" || !ultimo.texto.trim()) return jsonError(422, "sin_entrada");

  // Nunca un día futuro, igual que en todo registro.
  if (fechaDeRegistro(body.fecha) !== body.fecha) return jsonError(422, "fecha_invalida");

  const [plan, dishes] = await Promise.all([
    prisma.nutritionPlan.findFirst({
      where: { activo: true },
      include: { slots: { orderBy: { orden: "asc" } } },
    }),
    loadDishContext(40),
  ]);
  if (!plan || plan.slots.length === 0) return jsonError(409, "sin_plan_activo");

  const slots = plan.slots.map((s) => ({
    clave: s.clave,
    nombre: s.nombre,
    horaSugerida: s.horaSugerida,
    esOpcional: s.esOpcional,
  }));

  const horaLocal = new Date().toLocaleTimeString("es-MX", {
    timeZone: "America/Matamoros",
    hour: "2-digit",
    minute: "2-digit",
  });
  const hoy = localDayString();

  const encoder = new TextEncoder();
  const inicio = Date.now();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let vivo = true;
      const enviar = (evento: string, dato: unknown) => {
        if (!vivo) return;
        try {
          controller.enqueue(encoder.encode(`event: ${evento}\ndata: ${JSON.stringify(dato)}\n\n`));
        } catch {
          // El atleta cerró la pestaña o se fue la red: no es un error nuestro.
          vivo = false;
        }
      };

      try {
        controller.enqueue(encoder.encode(": abierto\n\n"));
      } catch {
        vivo = false;
      }

      try {
        const resultado = await dictarDia({
          body,
          slots,
          dishes,
          hoy,
          horaLocal,
          onProgreso: (p) => enviar(p.tipo, p),
        });
        enviar("listo", resultado);
        logEvent("dictado_stream_ok", { ms: Date.now() - inicio, comidas: resultado.comidas.length });
      } catch (err) {
        if (err instanceof AiUnavailableError) {
          logEvent("dictado_stream_sin_ia", { causa: err.causa, detalle: err.detalle, ms: Date.now() - inicio });
          enviar("sin_ia", { causa: err.causa, motivo: MOTIVO_LEGIBLE[err.causa] });
        } else {
          const errorId = newErrorId();
          logEvent("dictado_stream_error", { errorId, ms: Date.now() - inicio, ...errorInfo(err) });
          enviar("falla", { errorId });
        }
      } finally {
        if (vivo) {
          try {
            controller.close();
          } catch {
            // Ya cerrado desde el otro extremo.
          }
        }
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
});
