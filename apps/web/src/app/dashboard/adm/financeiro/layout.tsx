import { FinanceiroLayoutShell } from "./financeiro-layout-shell";

export default function FinanceiroLayout({ children }: { children: React.ReactNode }) {
  return <FinanceiroLayoutShell>{children}</FinanceiroLayoutShell>;
}
