"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Microfono } from "./Microfono";
import { EliminarDictado } from "./EliminarDictado";
import { conDictadoLibre } from "@/lib/db/dictados";
import { ChevronLeft, RotateCw, SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHoyData } from "@/lib/hooks/useHoyData";
import { registerMeal } from "@/lib/logic/registerMeal";
import { getDictado, mutarDictado } from "@/lib/db/dictados";
import { getDayLogByFecha } from "@/lib/db/dayLogs";
import { getMealEntriesForDay } from "@/lib/db/mealEntries";
import { leerEventos } from "@/lib/http/sse";
import { triggerFlush } from "@/lib/sync/flush";
import { localDayString } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { ResultadoDictado } from "@/lib/ai/dictado";
import type { DictadoRecord, MensajeDictado, PlanMealSlotClave } from "@/lib/db/types";
import { SelectorDia } from "./SelectorDia";
import { TarjetaComida } from "./TarjetaComida";
import { BloquePreguntas } from "./BloquePreguntas";
import {
  cuerpoDelTurno,
  desdeRespuesta,
  esRegistrable,
  fechaLarga,
  formatearRespuestas,
  formatoKcal,
  hayRespuestas,
  macrosDeBorrador,
  mensajeSinRespuesta,
  portionsInputDe,
  preguntasDesdeRespuesta,
  type RespuestaPregunta,
} from "./borrador";

const PLACEHOLDER =
  "Desayuné dos huevos con jamón y dos tortillas, a mediodía tres tacos de pastor…";

function claveBorradorTexto(id: string): string {
  return `appnutricion:dictado:${id}:texto`;
}

function leerTextoGuardado(id: string): string {
  try {
    return localStorage.getItem(claveBorradorTexto(id)) ?? "";
  } catch {
    return "";
  }
}

function guardarTexto(id: string, texto: string): void {
  try {
    if (texto) localStorage.setItem(claveBorradorTexto(id), texto);
    else localStorage.removeItem(claveBorradorTexto(id));
  } catch {
    // Navegación privada o almacenamiento lleno: el texto sigue en pantalla.
  }
}

function destinoDe(fecha: string): string {
  return fecha === localDayString() ? "/hoy" : `/historial/${fecha}`;
}

function marcarError(d: DictadoRecord, motivo: string): DictadoRecord {
  const i = d.mensajes.length - 1;
  if (i < 0 || d.mensajes[i].rol !== "usuario") return d;
  return { ...d, mensajes: d.mensajes.map((m, j) => (j === i ? { ...m, error: motivo } : m)) };
}

// Pantalla de una conversación de "Dictar el día".
//
// Orden de las cosas, y por qué:
// 1. Lo dictado se guarda en IndexedDB ANTES de llamar al modelo. Si la pestaña
//    muere a media espera (el teléfono la descarta, un despliegue), al volver
//    el mensaje sigue ahí con «Reintentar». Nunca se pierde lo dictado.
// 2. El borrador que devuelve el modelo se guarda en cuanto llega.
// 3. Registrar crea las comidas con `registerMeal` (los macros se congelan
//    ahí, §7.1), anota cada id en la sesión según se crea y marca la sesión
//    `registrada` ANTES de navegar. Un doble toque o reabrir la sesión no
//    puede duplicar comidas.
export function ConversacionDictado() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  // undefined = cargando; null = no existe en este teléfono.
  const [dictado, setDictado] = useState<DictadoRecord | null | undefined>(undefined);
  const [texto, setTexto] = useState("");
  const [respuestas, setRespuestas] = useState<Record<string, RespuestaPregunta>>({});
  const [pensando, setPensando] = useState(false);
  const [razon, setRazon] = useState("");
  const [segundos, setSegundos] = useState(0);
  const [registrando, setRegistrando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [altoPanel, setAltoPanel] = useState(160);

  const [audioActivo, ocuparAudio] = useState(false);
  const candado = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const fecha = dictado?.fecha ?? localDayString();
  const { loading, plan, foodGroups, foodItems, meals } = useHoyData(fecha);


  useEffect(() => {
    let vivo = true;
    void getDictado(id)
      .then((d) => {
        if (!vivo) return;
        setDictado(d ?? null);
        setTexto(leerTextoGuardado(id));
      })
      .catch(() => {
        if (vivo) setDictado(null);
      });
    return () => {
      vivo = false;
    };
  }, [id]);

  // El contador es la única señal de vida durante los segundos que el modelo
  // tarda en soltar su primer token de razonamiento.
  useEffect(() => {
    if (!pensando) return;
    const t = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [pensando]);

  // El panel de abajo cambia de alto (el textarea crece, aparece el botón de
  // registrar): el contenido reserva exactamente ese espacio para no quedar
  // escondido detrás.
  useEffect(() => {
    const el = panel.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setAltoPanel(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dictado?.estado]);

  // El textarea crece con el dictado, hasta un tope; después hace scroll.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.35))}px`;
  }, [texto]);

  const nMensajes = dictado?.mensajes.length ?? 0;
  useEffect(() => {
    if (nMensajes > 0) window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" });
  }, [nMensajes, pensando]);

  const gruposPorClave = useMemo(() => new Map(foodGroups.map((g) => [g.clave, g])), [foodGroups]);
  const idPorClave = useMemo(() => new Map(foodGroups.map((g) => [g.clave, g.id])), [foodGroups]);
  const slots = useMemo(() => plan?.slots ?? [], [plan]);

  if (dictado === undefined) {
    return (
      <main className="mx-auto max-w-md p-4">
        <p className="text-sm text-muted">Cargando…</p>
      </main>
    );
  }

  if (dictado === null) {
    return (
      <main className="mx-auto flex max-w-md flex-col gap-4 p-4">
        <p className="text-sm text-muted">
          No encontré esta conversación en este teléfono. Las conversaciones se guardan solo aquí.
        </p>
        <Button asChild variant="secondary">
          <Link href="/dictar">Ver mis conversaciones</Link>
        </Button>
      </main>
    );
  }

  const registrada = dictado.estado === "registrada";
  const borrador = dictado.borrador ?? [];
  const registrables = borrador.filter(esRegistrable);
  const sinRespuesta = !pensando ? mensajeSinRespuesta(dictado) : null;
  const ultimo = dictado.mensajes[dictado.mensajes.length - 1];
  const preguntas =
    !registrada && !pensando && ultimo?.rol === "asistente" ? (ultimo.preguntas ?? []) : [];
  const totalBorrador = macrosDeBorrador(borrador, gruposPorClave);
  const delRegistro = meals.filter((m) => !dictado.mealEntryIds.includes(m.entry.id));
  const kcalRegistradas = delRegistro.reduce((a, m) => a + m.portions.reduce((b, p) => b + p.kcal, 0), 0);
  const protRegistrada = delRegistro.reduce((a, m) => a + m.portions.reduce((b, p) => b + p.proteinaG, 0), 0);
  const titulosPorRef = new Map(borrador.map((c) => [c.ref, c.titulo]));

  // Optimista en pantalla y luego a disco, partiendo de lo que hay en disco.
  const persistir = async (cambio: (d: DictadoRecord) => DictadoRecord): Promise<DictadoRecord> => {
    setDictado((prev) => (prev ? cambio(prev) : prev));
    const d = await mutarDictado(id, cambio);
    setDictado(d);
    return d;
  };

  const pedirRespuesta = async (d: DictadoRecord) => {
    setPensando(true);
    setRazon("");
    setSegundos(0);
    setAviso(null);

    const fallar = (motivo: string) => persistir((x) => marcarError(x, motivo)).catch(() => undefined);

    const yaRegistrado = meals
      .filter((m) => !d.mealEntryIds.includes(m.entry.id))
      .map((m) => ({
        tiempo: m.entry.clave,
        titulo: m.entry.titulo,
        kcal: m.portions.reduce((a, p) => a + p.kcal, 0),
      }));

    try {
      const res = await fetch("/api/dictado/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cuerpoDelTurno(d, yaRegistrado)),
      });

      if (!res.ok || !res.body) {
        await fallar(
          res.status === 409
            ? "no hay un plan activo cargado"
            : res.status >= 400 && res.status < 500
              ? "no pude leer la conversación"
              : "el servidor no respondió bien"
        );
        return;
      }

      for await (const evento of leerEventos(res.body)) {
        if (evento.tipo === "razon") {
          const { texto: trozo } = evento.datos as { texto: string };
          setRazon((r) => r + trozo);
        } else if (evento.tipo === "fase") {
          const { fase } = evento.datos as { fase: string };
          if (fase === "reparando") setRazon((r) => r + "\n\n(reintentando la respuesta…)\n");
        } else if (evento.tipo === "listo") {
          const r = evento.datos as ResultadoDictado;
          if (!Array.isArray(r.comidas) || !Array.isArray(r.preguntas)) {
            await fallar("el modelo respondió algo que no entendí");
            return;
          }
          const claves = new Set<string>(slots.map((s) => s.clave));
          const respaldo: PlanMealSlotClave =
            slots.find((s) => s.clave === "comida")?.clave ?? slots[0]?.clave ?? "comida";
          const respuesta: MensajeDictado = {
            id: crypto.randomUUID(),
            rol: "asistente",
            texto: r.mensaje,
            creadoEn: new Date(),
            preguntas: preguntasDesdeRespuesta(r.preguntas),
          };
          await persistir((x) =>
            x.estado === "registrada"
              ? x
              : {
                  ...x,
                  mensajes: [...x.mensajes.map((m) => (m.error ? { ...m, error: null } : m)), respuesta],
                  // Una respuesta sin comidas NO vacía un borrador que ya
                  // existía: el modelo a veces contesta una pregunta suelta
                  // y olvida devolver el día. Quitar comidas se hace a mano.
                  borrador:
                    r.comidas.length === 0 && (x.borrador?.length ?? 0) > 0
                      ? x.borrador
                      : desdeRespuesta(r.comidas, x.borrador, claves, respaldo),
                }
          );
          return;
        } else if (evento.tipo === "sin_ia") {
          const { motivo } = evento.datos as { motivo?: string };
          await fallar(motivo ?? "el modelo no está disponible");
          return;
        } else if (evento.tipo === "falla") {
          await fallar("hubo un error al pensar la respuesta");
          return;
        }
      }
      // El stream terminó sin decir en qué acabó: se cortó la conexión.
      await fallar("se cortó la conexión");
    } catch {
      await fallar("no pude conectarme");
    } finally {
      setPensando(false);
    }
  };

  const enviar = async (contenido: string) => {
    const limpio = contenido.trim();
    if (!limpio || pensando || registrada) return;

    const mensaje: MensajeDictado = {
      id: crypto.randomUUID(),
      rol: "usuario",
      texto: limpio,
      creadoEn: new Date(),
    };

    // `pensando` desde ya y no hasta que salga la petición: entre guardar el
    // mensaje y llamar al modelo, el mensaje sin respuesta no debe ofrecer
    // «Reintentar» ni un instante.
    setPensando(true);
    let d: DictadoRecord;
    try {
      // Primero a disco, después al modelo.
      d = await persistir((x) => ({ ...x, mensajes: [...x.mensajes, mensaje] }));
    } catch {
      setPensando(false);
      setAviso("No pude guardar tu mensaje. Sigue aquí abajo; inténtalo otra vez.");
      return;
    }
    setTexto("");
    guardarTexto(id, "");
    setRespuestas({});
    await pedirRespuesta(d);
  };

  const ejecutar = (accion: () => Promise<void>) => {
    if (audioActivo || pensando || registrando) return;
    void conDictadoLibre(id, accion).catch(() => setAviso("La conversación está en uso. Intenta de nuevo en un momento."));
  };

  const enviarTexto = () => {
    // Si había respuestas a medio tocar, viajan junto con el texto en vez de
    // perderse en silencio.
    const respuestasTexto = hayRespuestas(respuestas) ? formatearRespuestas(preguntas, respuestas) : "";
    ejecutar(() => enviar([respuestasTexto, texto.trim()].filter(Boolean).join("\n")));
  };

  const reintentar = async () => {
    try {
      const d = await persistir((x) => ({
        ...x,
        mensajes: x.mensajes.map((m) => (m.error ? { ...m, error: null } : m)),
      }));
      await pedirRespuesta(d);
    } catch {
      setAviso("No pude reintentar. Vuelve a intentarlo.");
    }
  };

  const registrar = async () => {
    if (candado.current || !plan || foodGroups.length === 0) return;
    candado.current = true;
    setRegistrando(true);
    setAviso(null);

    try {
      let d = await mutarDictado(id, (x) =>
        x.estado === "registrada" ? x : { ...x, registrandoDesde: x.registrandoDesde ?? new Date() }
      );
      setDictado(d);

      if (d.estado !== "registrada") {
        const desde = d.registrandoDesde ?? new Date(0);
        const dictadoCompleto = d.mensajes
          .filter((m) => m.rol === "usuario")
          .map((m) => m.texto)
          .join("\n");

        // Si un intento anterior murió entre crear una comida y anotar su id
        // aquí, la comida ya existe: se reconoce y se adopta en vez de crear
        // otra igual.
        const dayLog = await getDayLogByFecha(d.fecha);
        const existentes = dayLog ? await getMealEntriesForDay(dayLog.id) : [];

        for (const c of d.borrador ?? []) {
          if (c.mealEntryId || !esRegistrable(c)) continue;
          const slot =
            plan.slots.find((s) => s.clave === c.tiempo) ??
            plan.slots.find((s) => s.clave === "comida") ??
            plan.slots[0];
          if (!slot) continue;
          const textoLibre = (c.textoOriginal ?? dictadoCompleto).slice(0, 2000) || null;

          const previa = existentes.find(
            (e) =>
              e.actualizadoEn >= desde &&
              e.clave === slot.clave &&
              e.titulo === c.titulo &&
              e.textoLibre === textoLibre &&
              !d.mealEntryIds.includes(e.id)
          );

          let mealEntryId = previa?.id ?? null;
          if (!mealEntryId) {
            const { entry } = await registerMeal({
              fecha: d.fecha,
              slot,
              foodGroups,
              dishId: c.dishId,
              titulo: c.titulo,
              textoLibre,
              confianzaIa: c.confianza,
              estadoClasificacion: "clasificado",
              portionsInput: portionsInputDe(c, idPorClave),
            });
            mealEntryId = entry.id;
          }

          const ref = c.ref;
          const creada = mealEntryId;
          d = await mutarDictado(id, (x) => ({
            ...x,
            borrador: (x.borrador ?? []).map((b) => (b.ref === ref ? { ...b, mealEntryId: creada } : b)),
            mealEntryIds: x.mealEntryIds.includes(creada) ? x.mealEntryIds : [...x.mealEntryIds, creada],
          }));
          setDictado(d);
        }

        d = await mutarDictado(id, (x) => ({ ...x, estado: "registrada" }));
        setDictado(d);
      }

      void triggerFlush("visible");
      router.push(destinoDe(d.fecha));
    } catch {
      setAviso("No se pudieron registrar todas. Las que ya quedaron no se repiten: vuelve a intentarlo.");
    } finally {
      candado.current = false;
      setRegistrando(false);
    }
  };

  const editable = !audioActivo && !registrada && !pensando && !registrando;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col">
      <header className="sticky top-0 z-30 flex flex-col gap-2 border-b border-border bg-background/95 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-1">
          <Link
            href="/dictar"
            aria-label="Volver a mis conversaciones"
            className="-ml-2 flex size-11 items-center justify-center text-muted"
          >
            <ChevronLeft className="size-6" />
          </Link>
          <h1 className="text-lg font-semibold text-foreground">Dictar el día</h1>
          <EliminarDictado id={id} registrada={registrada} bloqueado={pensando || registrando || audioActivo} alEliminar={() => router.replace("/dictar")} />
        </div>
        <SelectorDia
          fecha={dictado.fecha}
          bloqueado={registrada || pensando || registrando}
          onCambiar={(f) => void persistir((x) => ({ ...x, fecha: f })).catch(() => undefined)}
        />
      </header>

      <main className="flex flex-col gap-4 px-4 pt-4" style={{ paddingBottom: altoPanel + 24 }}>
        {dictado.mensajes.length === 0 && (
          <p className="text-sm text-muted">
            Cuéntame todo lo que comiste ese día, como te salga y de un jalón. Armo cada comida y solo te
            pregunto lo que cambie de verdad las calorías.
          </p>
        )}

        <ol className="flex flex-col gap-2">
          {dictado.mensajes.map((m) => (
            <li
              key={m.id}
              className={cn(
                "max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
                m.rol === "usuario"
                  ? "self-end bg-primary text-primary-foreground"
                  : "self-start bg-surface-raised text-foreground"
              )}
            >
              {m.texto}
            </li>
          ))}
        </ol>

        {sinRespuesta && !registrada && (
          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
            <p className="text-sm text-muted">
              {sinRespuesta.error
                ? `No llegó la respuesta: ${sinRespuesta.error}. Tu mensaje está guardado.`
                : "Tu mensaje está guardado, pero la respuesta no llegó."}
            </p>
            <Button variant="secondary" onClick={() => ejecutar(reintentar)}>
              <RotateCw />
              Reintentar
            </Button>
          </div>
        )}

        {pensando && <Razonando texto={razon} segundos={segundos} />}

        {borrador.length > 0 && (
          <section aria-label="Borrador del día" className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-muted">
              {registrada ? "Lo que registraste" : "Borrador del día"}
            </h2>
            <ul className="flex flex-col gap-3">
              {borrador.map((c) => (
                <TarjetaComida
                  key={c.ref}
                  comida={c}
                  slots={slots}
                  foodGroups={foodGroups}
                  foodItems={foodItems}
                  gruposPorClave={gruposPorClave}
                  soloLectura={!editable}
                  onCambiar={(nueva) =>
                    void persistir((x) => ({
                      ...x,
                      borrador: (x.borrador ?? []).map((b) => (b.ref === nueva.ref ? nueva : b)),
                    })).catch(() => undefined)
                  }
                  onQuitar={() =>
                    void persistir((x) => ({
                      ...x,
                      borrador: (x.borrador ?? []).filter((b) => b.ref !== c.ref),
                    })).catch(() => undefined)
                  }
                />
              ))}
            </ul>

            {!loading && (
              <div className="flex flex-col gap-0.5 rounded-2xl bg-surface-raised p-3 text-sm tabular-nums">
                <p className="flex justify-between gap-3">
                  <span className="text-muted">{registrada ? "Total registrado aquí" : "Total del borrador"}</span>
                  <span className="text-foreground">
                    {formatoKcal(totalBorrador.kcal)} kcal · P {Math.round(totalBorrador.proteinaG)} g
                  </span>
                </p>
                {plan && (
                  <p className="flex justify-between gap-3 text-xs text-muted">
                    <span>{delRegistro.length > 0 ? "Día completo con lo ya registrado" : "Objetivo del plan"}</span>
                    <span>
                      {delRegistro.length > 0 &&
                        `${formatoKcal(totalBorrador.kcal + kcalRegistradas)} / `}
                      {formatoKcal(plan.kcalObjetivo)} kcal · P{" "}
                      {delRegistro.length > 0 && `${Math.round(totalBorrador.proteinaG + protRegistrada)} / `}
                      {Math.round(plan.proteinaG)} g
                    </span>
                  </p>
                )}
              </div>
            )}
          </section>
        )}

        {preguntas.length > 0 && (
          <BloquePreguntas
            preguntas={preguntas}
            respuestas={respuestas}
            titulosPorRef={titulosPorRef}
            onCambiar={setRespuestas}
            onEnviar={() => ejecutar(() => enviar(formatearRespuestas(preguntas, respuestas)))}
            deshabilitado={!editable}
          />
        )}

        {registrada && (
          <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
            <p className="text-sm text-foreground">
              Registraste {dictado.mealEntryIds.length}{" "}
              {dictado.mealEntryIds.length === 1 ? "comida" : "comidas"} del{" "}
              <span className="capitalize">{fechaLarga(dictado.fecha)}</span>.
            </p>
            <ul className="flex flex-col">
              {borrador
                .filter((c) => c.mealEntryId)
                .map((c) => (
                  <li key={c.ref}>
                    <Link
                      href={`/comida/${c.mealEntryId}`}
                      className="flex min-h-11 items-center justify-between gap-2 text-sm text-foreground underline-offset-4 hover:underline"
                    >
                      <span className="truncate">{c.titulo}</span>
                      <span className="shrink-0 text-xs text-muted">
                        {slots.find((s) => s.clave === c.tiempo)?.nombre ?? c.tiempo}
                      </span>
                    </Link>
                  </li>
                ))}
            </ul>
            <Button asChild variant="secondary">
              <Link href={destinoDe(dictado.fecha)}>Ver el día</Link>
            </Button>
          </section>
        )}

        {aviso && <p className="text-sm text-warning">{aviso}</p>}
      </main>

      {!registrada && (
        <div
          ref={panel}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/95 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur"
        >
          <div className="mx-auto flex max-w-md flex-col gap-2 px-4">
            {registrables.length > 0 && (
              <Button
                size="lg"
                className="w-full"
                disabled={audioActivo || registrando || pensando || loading || !plan}
                onClick={() => ejecutar(registrar)}
              >
                {registrando
                  ? "Registrando…"
                  : `Registrar ${registrables.length} ${registrables.length === 1 ? "comida" : "comidas"}`}
              </Button>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <textarea
                ref={area}
                value={texto}
                rows={2}
                onChange={(e) => {
                  setTexto(e.target.value);
                  guardarTexto(id, e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    enviarTexto();
                  }
                }}
                placeholder={dictado.mensajes.length === 0 ? PLACEHOLDER : "Corrige o agrega algo…"}
                autoCapitalize="sentences"
                enterKeyHint="send"
                aria-label="Lo que comiste"
                className="min-h-14 min-w-0 flex-1 resize-none rounded-xl border border-border bg-surface p-3 text-base text-foreground placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              />
              <Microfono key={id} bloqueado={pensando || registrando} ocupar={ocuparAudio} agregar={(frase) => {
                const actual = area.current?.value ?? texto;
                const nuevo = actual + (actual && !/\s$/.test(actual) ? " " : "") + frase;
                setTexto(nuevo);
                guardarTexto(id, nuevo);
              }} />
              <Button
                size="icon"
                className="shrink-0 p-0"
                aria-label="Enviar"
                disabled={audioActivo || pensando || registrando || (!texto.trim() && !hayRespuestas(respuestas))}
                onClick={enviarTexto}
              >
                <SendHorizontal />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// El razonamiento del modelo tal cual sale, con el mismo patrón que
// `EntradaLibre`: 20-60 s de pantalla inerte se leen como una app colgada.
function Razonando({ texto, segundos }: { texto: string; segundos: number }) {
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (caja.current) caja.current.scrollTop = caja.current.scrollHeight;
  }, [texto]);

  return (
    <div className="flex flex-col gap-1.5 self-start">
      <p className="flex items-center justify-between gap-3 text-xs text-muted">
        <span>
          {texto ? "Pensando…" : "Leyendo lo que comiste…"} {segundos}s
        </span>
        <span>Tu mensaje ya está guardado</span>
      </p>
      {texto && (
        <div
          ref={caja}
          aria-live="polite"
          className="max-h-32 overflow-y-auto whitespace-pre-wrap rounded-xl bg-surface p-2.5 text-[11px] leading-relaxed text-muted"
        >
          {texto}
        </div>
      )}
    </div>
  );
}
