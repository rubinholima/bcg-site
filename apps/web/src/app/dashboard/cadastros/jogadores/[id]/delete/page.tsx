"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";

interface PlayerState {
  name: string;
  inactivatedAt?: string | null;
  deletedAt?: string | null;
}

export default function PlayerLifecyclePage() {
  const router = useRouter();
  const params = useParams();
  const id = params.id as string;
  const [player, setPlayer] = useState<PlayerState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inactivateReason, setInactivateReason] = useState("");
  const [inactivateDate, setInactivateDate] = useState("");
  const [reactivateReason, setReactivateReason] = useState("");
  const [trashReason, setTrashReason] = useState("");
  const [confirmTrash, setConfirmTrash] = useState(false);

  useEffect(() => {
    api
      .get<PlayerState>(`/players/${id}`)
      .then(({ data }) => setPlayer(data))
      .catch(() => setError("Erro ao carregar atleta"))
      .finally(() => setLoading(false));
  }, [id]);

  async function run(action: "inactivate" | "reactivate" | "soft_delete", reason: string, inactivatedOn?: string) {
    setBusy(true);
    setError(null);
    try {
      await api.post("/players/lifecycle", {
        action,
        playerIds: [id],
        reason,
        inactivatedOn,
      });
      router.push(
        action === "soft_delete"
          ? "/dashboard/cadastros/jogadores"
          : "/dashboard/cadastros/jogadores/arquivo",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível concluir");
      setBusy(false);
    }
  }

  if (loading) {
    return <p className="py-8 text-center text-muted-foreground">Carregando...</p>;
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-foreground">{player?.name || "Atleta"}</h1>
      </div>
      {error ? (
        <div className="rounded-md bg-destructive/15 p-3 text-sm text-destructive">{error}</div>
      ) : null}
      {player?.deletedAt ? (
        <Card>
          <CardHeader>
            <CardTitle>Lixeira de atletas</CardTitle>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline" className="min-h-11">
              <Link href="/dashboard/cadastros/jogadores/lixeira">Abrir lixeira</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Inativar atleta</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {player?.inactivatedAt ? (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="reactivate-reason">Motivo da reativação</Label>
                    <Textarea
                      id="reactivate-reason"
                      value={reactivateReason}
                      onChange={(event) => setReactivateReason(event.target.value)}
                    />
                  </div>
                  <Button
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => void run("reactivate", reactivateReason)}
                  >
                    Reativar atleta
                  </Button>
                </>
              ) : (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="inactivate-reason">Motivo</Label>
                    <Textarea
                      id="inactivate-reason"
                      value={inactivateReason}
                      onChange={(event) => setInactivateReason(event.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="inactivate-date">Data</Label>
                    <Input
                      id="inactivate-date"
                      type="date"
                      value={inactivateDate}
                      onChange={(event) => setInactivateDate(event.target.value)}
                      className="text-foreground [&::-webkit-datetime-edit]:text-foreground"
                    />
                  </div>
                  <Button
                    className="min-h-11"
                    disabled={busy}
                    onClick={() => void run("inactivate", inactivateReason, inactivateDate)}
                  >
                    Inativar atleta
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Mover para a lixeira</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="trash-reason">Motivo</Label>
                <Textarea
                  id="trash-reason"
                  value={trashReason}
                  onChange={(event) => setTrashReason(event.target.value)}
                />
              </div>
              <Button
                variant="destructive"
                className="min-h-11"
                disabled={busy || !trashReason.trim()}
                onClick={() => setConfirmTrash(true)}
              >
                Mover para a lixeira
              </Button>
            </CardContent>
          </Card>
        </>
      )}
      <Button asChild variant="outline" className="min-h-11">
        <Link href="/dashboard/cadastros/jogadores">Voltar</Link>
      </Button>

      <AlertDialog open={confirmTrash} onOpenChange={setConfirmTrash}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mover para a lixeira</AlertDialogTitle>
            <AlertDialogDescription>
              {player?.name} sai das listas operacionais. O histórico permanece. Isso não é inativar atleta.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11" disabled={busy}>
              Cancelar
            </AlertDialogCancel>
            <Button
              variant="destructive"
              className="min-h-11"
              disabled={busy}
              onClick={() => void run("soft_delete", trashReason)}
            >
              Mover para a lixeira
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
