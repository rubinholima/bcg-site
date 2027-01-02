"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Player } from "../MatchEvaluationBoard";

type Props = {
  fixtureId: string;
  clubId: string;
  players: Player[];
  selected: string;
  disabled: boolean;
  pick: (id: string) => void;
  reload: () => Promise<void>;
  setAdding: (value: boolean) => void;
};

export function ShirtSelector({ fixtureId, clubId, players, selected, disabled, pick, reload, setAdding }: Props) {
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [position, setPosition] = useState("");
  const [message, setMessage] = useState("");
  const entered = [...new Set(players.flatMap(p => p.shirtNumber == null ? [] : [p.shirtNumber]))].sort((a, b) => a - b);

  async function open(shirtNumber: number) {
    if (disabled || !Number.isInteger(shirtNumber) || shirtNumber < 1 || shirtNumber > 999) return;
    setMessage("");
    const matches = players.filter(p => p.shirtNumber === shirtNumber);
    if (matches.length > 1 || matches[0]?.identityConflict) {
      setMessage("Conflito de identificação. Confira a camisa com a coordenação.");
      return;
    }
    setAdding(true);
    try {
      let id = matches[0]?.athlete.id;
      if (!id || name.trim() || position.trim()) {
        const res = await api.post<{ athleteId: string }>(`/captacao/competitions/fixtures/${fixtureId}/shirt`, {
          clubId, shirtNumber, name: name.trim(), position: position.trim(),
        });
        id = res.data.athleteId;
        await reload();
      }
      setNumber("");
      setName("");
      setPosition("");
      pick(id);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Não foi possível abrir a camisa. Confira a equipe e tente novamente.");
    } finally {
      setAdding(false);
    }
  }

  return (
    <form className="min-w-0 rounded-xl border border-primary/30 bg-primary/5 p-3"
      onSubmit={event => { event.preventDefault(); void open(Number(number)); }}>
      <fieldset disabled={disabled} className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input id="camisa-rapida" aria-label="Número da camisa" placeholder="Nº" inputMode="numeric" pattern="[0-9]{1,3}"
            maxLength={3} value={number} onChange={event => setNumber(event.target.value.replace(/\D/g, "").slice(0, 3))}
            className="h-12 min-w-16 flex-1 basis-16 text-center text-lg font-semibold tabular-nums" />
          <Button type="submit" className="min-h-12 flex-auto" disabled={Number(number) < 1}>Avaliar por camisa</Button>
        </div>
        <details className="text-sm">
          <summary className="flex min-h-11 cursor-pointer items-center text-primary">+ Nome e posição opcionais</summary>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input aria-label="Nome opcional" placeholder="Nome" maxLength={180} value={name} onChange={e => setName(e.target.value)} className="h-11" />
            <Input aria-label="Posição opcional" placeholder="Posição" maxLength={80} value={position} onChange={e => setPosition(e.target.value)} className="h-11" />
          </div>
        </details>
        {entered.length > 0 && <p className="text-xs font-medium">Camisas desta equipe</p>}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(2.875rem,1fr))] gap-1.5">
          {(entered.length ? entered : Array.from({ length: 11 }, (_, i) => i + 1)).map(n => {
            const player = players.find(p => p.shirtNumber === n);
            const current = selected === player?.athlete.id;
            return <Button key={n} type="button" aria-pressed={current} aria-label={`Camisa ${n}`}
              variant={current ? "default" : "outline"} className="min-h-11 min-w-0 px-1 text-base tabular-nums"
              onClick={() => void open(n)}>{n}{player?.identityConflict && "!"}</Button>;
          })}
        </div>
        {message && <p role="alert" className="text-sm text-destructive">{message}</p>}
      </fieldset>
    </form>
  );
}
