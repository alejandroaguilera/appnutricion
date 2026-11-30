"use client";

import { useEffect, useState } from "react";

// La hora "de ahora" para lo que depende del reloj (qué tiempo resaltar, si
// el día mostrado es hoy). Se refresca cada minuto solo con la pestaña
// visible, y al volver a ella: una PWA puede quedar horas en segundo plano.
export function useAhora(cadaMs: number = 60_000): Date {
  const [ahora, setAhora] = useState(() => new Date());

  useEffect(() => {
    const tic = () => {
      if (document.visibilityState === "visible") setAhora(new Date());
    };
    const id = window.setInterval(tic, cadaMs);
    document.addEventListener("visibilitychange", tic);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tic);
    };
  }, [cadaMs]);

  return ahora;
}
