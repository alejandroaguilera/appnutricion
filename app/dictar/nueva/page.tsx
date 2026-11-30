import { Suspense } from "react";
import { Screen } from "@/components/shell/Screen";
import { NuevoDictado } from "@/components/dictar/NuevoDictado";

// `useSearchParams` exige un límite de Suspense para no forzar el render
// dinámico de toda la ruta.
export default function NuevaConversacionPage() {
  return (
    <Suspense
      fallback={
        <Screen sinTabs>
          <p className="text-sm text-muted">Abriendo conversación…</p>
        </Screen>
      }
    >
      <NuevoDictado />
    </Suspense>
  );
}
