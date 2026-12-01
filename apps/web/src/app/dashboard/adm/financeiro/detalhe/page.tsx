"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "@/lib/api";

type Row = { id: string; description: string; amount: number | null; currency: string; date: string; href?: string };

export default function FinanceiroDetalhePage() {
  const params = useSearchParams();
  const [rows, setRows] = useState<Row[]>([]);
  const [count, setCount] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const query = params.toString();
    if (!query.includes("indicator=")) return;
    void api.get<{ count: number; records: Row[] }>(`/financeiro/gestao/painel/detalhe?${query}`).then(({ data }) => {
      setRows(data.records);
      setCount(data.count);
    }).catch(() => setError("Não foi possível abrir o indicador."));
  }, [params]);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{count} registro(s) com o mesmo filtro do painel.</p>
      {error ? <p className="text-sm text-red-300">{error}</p> : null}
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum registro nesta página.</p> : null}
      {rows.map((row) => (
        <Link key={row.id} href={row.href ?? `/dashboard/adm/financeiro/lancamentos/${row.id}`} className="block rounded-md border border-border p-3 text-sm text-foreground">
          {row.date} · {row.currency} · {row.amount ?? "sem valor"} · {row.description}
        </Link>
      ))}
    </div>
  );
}
