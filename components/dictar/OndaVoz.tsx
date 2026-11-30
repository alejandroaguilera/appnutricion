import { useEffect, useRef, useState } from "react";

const BARRAS = 28;
const CADA_MS = 55;
// Por debajo de esto es ruido de fondo: no cuenta como voz.
const UMBRAL_VOZ = 0.06;
const SILENCIO_MS = 3500;

// Onda en vivo de lo que entra por el micrófono mientras se graba.
//
// No es decoración: es la única señal de que el teléfono SÍ está escuchando.
// Sin ella, un micrófono tapado o un permiso a medias se descubre hasta que la
// transcripción vuelve vacía, después de haber dictado el día entero.
//
// Las barras son un historial corto del volumen (lo más nuevo a la derecha).
// Se pintan tocando el DOM directo desde `requestAnimationFrame`: pasar cada
// cuadro por el estado de React volvería a renderizar el compositor 60 veces
// por segundo.
export function OndaVoz({ flujo }: { flujo: MediaStream }) {
  const barras = useRef<(HTMLSpanElement | null)[]>([]);
  const [sinVoz, setSinVoz] = useState(false);

  useEffect(() => {
    const Contexto =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Contexto) return;

    const ctx = new Contexto();
    // En iOS el contexto puede nacer suspendido aunque venga de un toque.
    void ctx.resume().catch(() => undefined);
    const fuente = ctx.createMediaStreamSource(flujo);
    const analizador = ctx.createAnalyser();
    analizador.fftSize = 512;
    fuente.connect(analizador);

    const muestras = new Uint8Array(analizador.fftSize);
    const niveles = new Array<number>(BARRAS).fill(0);
    let suave = 0;
    let ultimoPaso = 0;
    let ultimaVoz = performance.now();
    let avisado = false;
    let cuadro = 0;

    const pintar = (ahora: number) => {
      cuadro = requestAnimationFrame(pintar);

      analizador.getByteTimeDomainData(muestras);
      let suma = 0;
      for (const m of muestras) {
        const v = (m - 128) / 128;
        suma += v * v;
      }
      // RMS → 0..1 con curva: la voz normal ronda 0.05-0.2 de RMS y sin la
      // raíz las barras apenas se moverían.
      const nivel = Math.min(1, Math.sqrt(Math.sqrt(suma / muestras.length)) * 1.6);
      // Sube rápido, baja despacio: se lee como voz y no como parpadeo.
      suave = nivel > suave ? nivel : suave * 0.85 + nivel * 0.15;

      if (suave > UMBRAL_VOZ * 3) {
        ultimaVoz = ahora;
        if (avisado) {
          avisado = false;
          setSinVoz(false);
        }
      } else if (!avisado && ahora - ultimaVoz > SILENCIO_MS) {
        avisado = true;
        setSinVoz(true);
      }

      if (ahora - ultimoPaso >= CADA_MS) {
        ultimoPaso = ahora;
        niveles.shift();
        niveles.push(suave);
      } else {
        niveles[BARRAS - 1] = Math.max(niveles[BARRAS - 1], suave);
      }

      for (let i = 0; i < BARRAS; i++) {
        const el = barras.current[i];
        if (!el) continue;
        const n = niveles[i];
        el.style.transform = `scaleY(${Math.max(0.12, n)})`;
        el.style.opacity = String(n > UMBRAL_VOZ * 3 ? 1 : 0.4);
      }
    };
    cuadro = requestAnimationFrame(pintar);

    return () => {
      cancelAnimationFrame(cuadro);
      fuente.disconnect();
      void ctx.close().catch(() => undefined);
    };
  }, [flujo]);

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <div aria-hidden className="flex h-8 min-w-0 flex-1 items-center gap-[3px]">
        {Array.from({ length: BARRAS }, (_, i) => (
          <span
            key={i}
            ref={(el) => {
              barras.current[i] = el;
            }}
            className="h-full min-w-0 flex-1 origin-center rounded-full bg-primary"
            style={{ transform: "scaleY(0.12)", opacity: 0.4 }}
          />
        ))}
      </div>
      {sinVoz && <span className="shrink-0 text-xs text-warning">No te escucho</span>}
    </div>
  );
}
