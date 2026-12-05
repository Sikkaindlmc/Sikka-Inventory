import { ReactNode } from "react";
export default function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-line bg-white shadow-card ${className}`}>{children}</section>;
}
