import { ReactNode } from "react";
export default function ResponsiveCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <article className={`p-4 ${className}`}>{children}</article>;
}
