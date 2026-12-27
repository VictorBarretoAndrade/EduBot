/* Número com o nome embaixo: a forma única de mostrar contagens (sem cartão, sem barra).
   No celular, quatro ou mais viram duas colunas (styles.css). */
import type { ReactNode } from "react";

export const Numeros = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <dl className={`numeros ${className}`}>{children}</dl>
);

export const Numero = ({ valor, rotulo, apoio }: { valor: ReactNode; rotulo: string; apoio?: ReactNode }) => (
  <div className="flex flex-col-reverse justify-end">
    <dt className="text-sm text-muted">{rotulo}{apoio}</dt>
    <dd className="text-xl font-bold text-ink">{valor}</dd>
  </div>
);
