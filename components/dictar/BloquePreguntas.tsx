"use client";

import { Chip } from "@/components/ui/chip";
import { Button } from "@/components/ui/button";
import { hayRespuestas, type RespuestaPregunta } from "./borrador";
import type { PreguntaDictado } from "@/lib/db/types";

// Las preguntas de la IA, tocables. Contestar es opcional: el botón de
// registrar no espera a que se contesten (la confirmación es obligatoria,
// las preguntas no).
export function BloquePreguntas({
  preguntas,
  respuestas,
  titulosPorRef,
  onCambiar,
  onEnviar,
  deshabilitado,
}: {
  preguntas: PreguntaDictado[];
  respuestas: Record<string, RespuestaPregunta>;
  titulosPorRef: Map<string, string>;
  onCambiar: (r: Record<string, RespuestaPregunta>) => void;
  onEnviar: () => void;
  deshabilitado: boolean;
}) {
  const de = (id: string): RespuestaPregunta => respuestas[id] ?? { seleccion: [], libre: "" };

  const tocar = (p: PreguntaDictado, opcion: string) => {
    const actual = de(p.id);
    const ya = actual.seleccion.includes(opcion);
    const seleccion = p.multiple
      ? ya
        ? actual.seleccion.filter((o) => o !== opcion)
        : [...actual.seleccion, opcion]
      : ya
        ? []
        : [opcion];
    onCambiar({ ...respuestas, [p.id]: { ...actual, seleccion } });
  };

  return (
    <section aria-label="Preguntas para afinar" className="flex flex-col gap-3">
      <p className="text-xs text-muted">Si quieres afinar, contesta lo que sepas. También puedes registrar así.</p>
      {preguntas.map((p) => {
        const r = de(p.id);
        const comida = p.comidaRef ? titulosPorRef.get(p.comidaRef) : null;
        return (
          <div key={p.id} className="flex flex-col gap-2 rounded-2xl border border-border bg-surface-raised p-3">
            <div>
              {comida && <p className="text-xs text-muted">{comida}</p>}
              <p className="text-sm font-medium text-foreground">{p.texto}</p>
              {p.multiple && <p className="text-xs text-muted">Puedes elegir varias.</p>}
            </div>
            {p.opciones.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {p.opciones.map((o) => (
                  <Chip key={o} selected={r.seleccion.includes(o)} onClick={() => tocar(p, o)} disabled={deshabilitado}>
                    {o}
                  </Chip>
                ))}
              </div>
            )}
            <input
              value={r.libre}
              onChange={(e) => onCambiar({ ...respuestas, [p.id]: { ...r, libre: e.target.value } })}
              placeholder="Otra respuesta"
              autoCapitalize="sentences"
              disabled={deshabilitado}
              className="h-11 rounded-xl border border-border bg-surface px-3 text-base text-foreground placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </div>
        );
      })}
      <Button variant="secondary" onClick={onEnviar} disabled={deshabilitado || !hayRespuestas(respuestas)}>
        Enviar respuestas
      </Button>
    </section>
  );
}
