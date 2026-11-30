import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { eliminarDictado } from "@/lib/db/dictados";

export function EliminarDictado({ id, registrada, bloqueado, alEliminar }: {
  id: string; registrada: boolean; bloqueado?: boolean; alEliminar: () => void;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function borrar() {
    setOcupado(true);
    try {
      await eliminarDictado(id);
      alEliminar();
    } catch {
      setAviso("Ahora no se puede eliminar la conversación. Intenta de nuevo en un momento.");
    } finally {
      setOcupado(false);
    }
  }
  return <div className="ml-auto text-right">
    {confirmar ? <>
      <p className="text-sm text-muted">¿Eliminar la conversación? {registrada && "Las comidas ya registradas se quedan en tu día."}</p>
      <Button variant="ghost" disabled={ocupado} onClick={() => { setConfirmar(false); setAviso(""); }}>Cancelar</Button>
      <Button variant="secondary" disabled={bloqueado || ocupado} onClick={borrar}>Eliminar</Button>
    </> : <Button size="icon" variant="ghost" disabled={bloqueado} aria-label="Eliminar conversación" onClick={() => setConfirmar(true)}><Trash2 /></Button>}
    {aviso && <p role="status" className="text-sm text-muted">{aviso}</p>}
  </div>;
}
