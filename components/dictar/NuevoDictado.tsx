"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Screen } from "@/components/shell/Screen";
import { crearDictado } from "@/lib/db/dictados";
import { fechaDeRegistro } from "@/lib/date";

// `/dictar/nueva[?fecha=YYYY-MM-DD]` — crea la sesión con UUID de cliente y
// reemplaza la URL por la de la conversación. Es contrato: Hoy enlaza aquí.
// `router.replace` y no `push`: "atrás" desde la conversación no debe volver
// aquí y acuñar otra sesión vacía.
export function NuevoDictado() {
  const router = useRouter();
  const search = useSearchParams();
  const fecha = fechaDeRegistro(search.get("fecha"));
  const creada = useRef(false);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    // El ref sobrevive al doble montaje de desarrollo: una sola sesión.
    if (creada.current) return;
    creada.current = true;
    const id = crypto.randomUUID();
    crearDictado(id, fecha)
      .then(() => router.replace(`/dictar/${id}`))
      .catch(() => setFallo(true));
  }, [fecha, router]);

  return (
    <Screen sinTabs>
      {fallo ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted">No pude abrir la conversación en este teléfono.</p>
          <Link href="/dictar" className="text-sm text-foreground underline underline-offset-4">
            Volver
          </Link>
        </div>
      ) : (
        <p className="text-sm text-muted">Abriendo conversación…</p>
      )}
    </Screen>
  );
}
