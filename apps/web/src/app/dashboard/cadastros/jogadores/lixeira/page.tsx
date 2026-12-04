"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";
import { getCategoryLabel } from "@/lib/fixture-categories";
import { JogadoresSubNav } from "../JogadoresSubNav";

interface RecycleRow {
  id: string;
  name: string;
  category?: string | null;
  tenantName: string;
  deletedAt: string;
  deletionReason?: string | null;
  deletedByName: string;
}

function formatWhen(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

export default function AthleteRecycleBinPage() {
  const [rows, setRows] = useState<RecycleRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [target, setTarget] = useState<RecycleRow | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const { data } = await api.get<RecycleRow[]>("/players/recycle-bin");
      setRows(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar a lixeira");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function restore() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/players/${target.id}/restore`, { reason });
      setTarget(null);
      setReason("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível restaurar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <JogadoresSubNav active="/dashboard/cadastros/jogadores/lixeira" />
      <Card>
        <CardHeader>
          <CardTitle>Lixeira de atletas</CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <div className="mb-3 rounded-md bg-destructive/15 p-3 text-sm text-destructive">{error}</div>
          ) : null}
          {loading ? (
            <p className="py-8 text-center text-muted-foreground">Carregando...</p>
          ) : rows.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">Nenhum atleta na lixeira.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Atleta</TableHead>
                    <TableHead>Empresa</TableHead>
                    <TableHead>Categoria</TableHead>
                    <TableHead>Exclusão</TableHead>
                    <TableHead>Responsável</TableHead>
                    <TableHead>Motivo</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">{row.name}</TableCell>
                      <TableCell>{row.tenantName}</TableCell>
                      <TableCell>{getCategoryLabel(row.category ?? "", "pt") || row.category || "—"}</TableCell>
                      <TableCell>{formatWhen(row.deletedAt)}</TableCell>
                      <TableCell>{row.deletedByName}</TableCell>
                      <TableCell className="max-w-[16rem] whitespace-normal">{row.deletionReason || "—"}</TableCell>
                      <TableCell>
                        <Button className="min-h-11" variant="outline" onClick={() => setTarget(row)}>
                          Restaurar
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Button asChild variant="outline" className="min-h-11">
        <Link href="/dashboard/cadastros/jogadores">Voltar</Link>
      </Button>

      <AlertDialog open={!!target} onOpenChange={(open) => !open && setTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restaurar {target?.name}</AlertDialogTitle>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="restore-reason">Motivo</Label>
            <Input
              id="restore-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={busy}>
              Cancelar
            </AlertDialogCancel>
            <Button className="min-h-11" disabled={busy || !reason.trim()} onClick={() => void restore()}>
              Restaurar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
