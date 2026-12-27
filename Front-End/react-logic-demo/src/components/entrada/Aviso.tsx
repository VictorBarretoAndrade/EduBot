/* Aviso de erro junto do campo ou do botão: triângulo + frase em tinta, sem depender de cor. */
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

export const Aviso = ({ id, children, className = "", alerta = true }: { id?: string; children: ReactNode; className?: string; alerta?: boolean }) => (
  <div id={id} role={alerta ? "alert" : undefined} className={`flex items-start gap-2 text-sm font-medium text-ink ${className}`}>
    <TriangleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
    <div className="min-w-0">{children}</div>
  </div>
);
