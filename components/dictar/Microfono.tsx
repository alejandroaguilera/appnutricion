import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OndaVoz } from "./OndaVoz";

const suscribir = () => () => {};
const disponible = () => typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
const liberar = (flujo: MediaStream) => flujo.getTracks().forEach(pista => pista.stop());

export function Microfono({ bloqueado, agregar, ocupar }: {
  bloqueado: boolean; agregar: (texto: string) => void; ocupar: (activo: boolean) => void;
}) {
  const compatible = useSyncExternalStore(suscribir, disponible, () => false);
  const [fase, cambiar] = useState<"libre" | "permiso" | "grabando" | "transcribiendo">("libre");
  const [segundos, contar] = useState(0);
  const [aviso, avisar] = useState("");
  // El flujo vivo del micrófono, para dibujar la onda mientras se graba.
  const [flujoVivo, verFlujo] = useState<MediaStream | null>(null);
  const sesion = useRef<AbortController | null>(null);
  const grabador = useRef<MediaRecorder | null>(null);
  const alTexto = useRef(agregar);
  useEffect(() => { alTexto.current = agregar; }, [agregar]);
  const desocupar = useEffectEvent(() => ocupar(false));
  useEffect(() => () => {
    sesion.current?.abort();
    desocupar();
  }, []);

  async function iniciar() {
    if (sesion.current) return;
    const control = new AbortController();
    sesion.current = control;
    ocupar(true);
    cambiar("permiso");
    avisar("");
    let flujo: MediaStream | undefined;
    function terminar() {
      control.abort();
      if (sesion.current === control) sesion.current = null;
      cambiar("libre");
      ocupar(false);
    }
    try {
      flujo = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (control.signal.aborted) { liberar(flujo); return; }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find(tipo => MediaRecorder.isTypeSupported(tipo));
      const rec = new MediaRecorder(flujo, mimeType ? { mimeType } : undefined);
      grabador.current = rec;
      const partes: Blob[] = [];
      const inicio = Date.now();
      const reloj = window.setInterval(() => contar(Math.floor((Date.now() - inicio) / 1000)), 500);
      const limite = window.setTimeout(() => { if (rec.state === "recording") rec.stop(); }, 300000);
      const limpiar = () => {
        clearInterval(reloj);
        clearTimeout(limite);
        verFlujo(null);
        if (flujo) liberar(flujo);
      };
      control.signal.addEventListener("abort", () => {
        if (rec.state !== "inactive") rec.stop();
        limpiar();
      }, { once: true });
      rec.ondataavailable = e => partes.push(e.data);
      rec.onerror = () => {
        if (control.signal.aborted) return;
        avisar("Se interrumpió la grabación.");
        terminar();
      };
      rec.onstop = async () => {
        limpiar();
        if (control.signal.aborted) return;
        cambiar("transcribiendo");
        try {
          const res = await fetch("/api/transcribe", {
            method: "POST", body: new Blob(partes, { type: rec.mimeType }), signal: control.signal,
          });
          if (!res.ok) throw new Error();
          const { texto } = await res.json();
          if (!control.signal.aborted) alTexto.current(texto);
        } catch {
          if (!control.signal.aborted) avisar("No se pudo transcribir el audio. Puedes volver a dictarlo.");
        } finally {
          if (!control.signal.aborted) terminar();
        }
      };
      rec.start();
      verFlujo(flujo);
      contar(0);
      cambiar("grabando");
    } catch {
      if (flujo) liberar(flujo);
      if (!control.signal.aborted) {
        avisar("No se pudo acceder al micrófono.");
        terminar();
      }
    }
  }
  if (!compatible) return null;
  const grabando = fase === "grabando";
  return <>
    <Button variant="secondary" size="icon" className="shrink-0" aria-label={grabando ? "Detener y transcribir" : "Dictar"}
      disabled={bloqueado || fase === "permiso" || fase === "transcribiendo"}
      onClick={() => grabando ? grabador.current?.stop() : void iniciar()}>
      {grabando ? <Square /> : <Mic />}
    </Button>
    {(fase !== "libre" || aviso) && <div className="order-last flex basis-full items-center justify-between gap-3 text-sm text-muted">
      <span role="status" className="shrink-0 tabular-nums">{grabando ? `Grabando · ${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, "0")}` :
        fase === "permiso" ? "Esperando permiso…" : fase === "transcribiendo" ? "Transcribiendo…" : aviso}</span>
      {grabando && flujoVivo && <OndaVoz flujo={flujoVivo} />}
      {fase !== "libre" && <Button variant="ghost" onClick={() => {
        sesion.current?.abort();
        sesion.current = null;
        cambiar("libre");
        ocupar(false);
      }}>Cancelar</Button>}
    </div>}
  </>;
}
