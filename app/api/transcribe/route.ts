import { NextResponse } from "next/server";
import { withRoute, jsonError } from "@/lib/http/route";
import { transcribirAudio } from "@/lib/ai/transcribe";
import { AiUnavailableError, MOTIVO_LEGIBLE } from "@/lib/ai/provider";

const MAX_BYTES = 20 * 1024 * 1024;

export const POST = withRoute<unknown>("transcribe.post", async (req) => {
  if (Number(req.headers.get("content-length")) > MAX_BYTES) return jsonError(413, "audio_demasiado_grande");
  const lector = req.body?.getReader();
  if (!lector) return jsonError(400, "audio_vacio");
  const partes: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const { value, done } = await lector.read();
    if (done) break;
    bytes += value.length;
    if (bytes > MAX_BYTES) {
      await lector.cancel();
      return jsonError(413, "audio_demasiado_grande");
    }
    partes.push(value);
  }
  if (!bytes) return jsonError(400, "audio_vacio");
  const tipo = req.headers.get("content-type")?.split(";")[0];
  if (!tipo?.startsWith("audio/")) return jsonError(415, "tipo_invalido");
  try {
    const { texto } = await transcribirAudio({
      buffer: Buffer.concat(partes, bytes),
      nombre: tipo === "audio/mp4" ? "dictado.mp4" : tipo === "audio/webm" ? "dictado.webm" : "dictado",
    });
    return NextResponse.json({ texto });
  } catch (err) {
    if (err instanceof AiUnavailableError) {
      return jsonError(503, "ia_no_disponible", { causa: err.causa, motivo: MOTIVO_LEGIBLE[err.causa] });
    }
    throw err;
  }
});
