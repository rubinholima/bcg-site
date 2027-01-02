"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { PageSection } from "@/components/dashboard/cup360/Cup360PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const labels = { pending: "Identificação pendente", identified: "Identificado", conflict: "Conflito de identificação" };
type Participant = {
  fixtureId: string; match: string; team: string; clubId: string; name: string; shirtNumber: number;
  athleteId: string; evaluators: string[]; status: keyof typeof labels; proposed?: string; duplicate: boolean;
};
type Candidate = { id: string; name: string; currentClub: string | null; sourceIdentity: string };

function Verification({ row, url, refresh }: { row: Participant; url: string; refresh: () => void }) {
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<Candidate[]>([]);
  const [targetId, setTargetId] = useState("");
  const [name, setName] = useState("");
  const [registration, setRegistration] = useState("");
  const [evidence, setEvidence] = useState("");
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setOptions([]);
    if (search.trim().length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void api.get<Candidate[]>(url + "?search=" + encodeURIComponent(search.trim()), { signal: controller.signal })
        .then(res => { if (!controller.signal.aborted) setOptions(res.data); })
        .catch(() => { if (!controller.signal.aborted) setError("Falha na busca. Tente novamente."); });
    }, 300);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [search, url]);

  return <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-lg border p-3 text-sm">
    <legend className="max-w-full break-words px-1 font-medium">{row.match} · {row.team} · Camisa {row.shirtNumber} · {row.name}</legend>
    {row.proposed && <p className="text-amber-600">Identificação divergente · {row.proposed}</p>}
    <div className="grid gap-2 md:grid-cols-2">
      <label>Buscar por nome ou registro
        <Input value={search} className="h-11" onChange={e => { setSearch(e.target.value); setTargetId(""); setApproved(false); }} />
      </label>
      <label className="min-w-0">Cadastro existente
        <NativeSelect className="h-11 w-full" value={targetId} onChange={e => { setTargetId(e.target.value); setApproved(false); }}>
          <option value="">Usar registro da escalação verificada</option>
          {options.map(item => <option key={item.id} value={item.id}>{item.name} · {item.currentClub} · {item.sourceIdentity}</option>)}
        </NativeSelect>
      </label>
      {!targetId && <>
        <label>Nome oficial<Input className="h-11" maxLength={180} value={name} onChange={e => { setName(e.target.value); setApproved(false); }} /></label>
        <label>Registro oficial<Input className="h-11" maxLength={120} value={registration} onChange={e => { setRegistration(e.target.value); setApproved(false); }} /></label>
      </>}
      <label className="md:col-span-2">Fonte da conferência
        <Input className="h-11" value={evidence} maxLength={500} placeholder="Documento, link ou referência do clube" onChange={e => setEvidence(e.target.value)} />
      </label>
    </div>
    {row.status === "conflict" && <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={approved} onChange={e => setApproved(e.target.checked)} />
      Conferi a divergência e aprovo o vínculo, incluindo os destaques de monitoramento.
    </label>}
    <Button type="button" className="min-h-11" disabled={!evidence.trim() || (!targetId && (!name.trim() || !registration.trim())) ||
      (row.status === "conflict" && !approved)} onClick={async () => {
      setBusy(true);
      setError("");
      try {
        const result = await api.post<{ conflict: boolean }>(`/captacao/competitions/fixtures/${row.fixtureId}/identify`, {
          athleteId: row.athleteId, clubId: row.clubId, shirtNumber: row.shirtNumber, evidence,
          confirm: true, resolveConflict: approved, ...(targetId ? { targetId } : { name, registrationId: registration }),
        });
        if (result.data.conflict && row.status === "conflict") setError("Vínculo incompatível com o cadastro atual. Nenhuma avaliação foi mesclada.");
        else refresh();
      } catch (err) { setError(err instanceof Error ? err.message : "Falha ao confirmar a identificação."); }
      finally { setBusy(false); }
    }}>Confirmar identificação</Button>
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}

export function ShirtIdentification({ competitionId }: { competitionId: string }) {
  const url = `/captacao/competitions/${competitionId}/identities`;
  const [rows, setRows] = useState<Participant[]>([]);
  const [selected, setSelected] = useState<Participant>();
  const [identified, setIdentified] = useState(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = () => { setSelected(undefined); setRevision(v => v + 1); };
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void api.get<Participant[]>(url, { signal: controller.signal, cache: "no-store" })
      .then(res => { if (!controller.signal.aborted) setRows(res.data); })
      .catch(() => { if (!controller.signal.aborted) setError("Falha ao consultar as camisas."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [url, revision]);
  const visible = rows.filter(r => (r.status === "identified") === identified);
  return <PageSection title="Atletas pendentes de identificação">
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" className="min-h-11" onClick={refresh}>Atualizar</Button>
      <Button variant="outline" className="min-h-11" onClick={() => { setSelected(undefined); setIdentified(!identified); }}>
        {identified ? "Ver pendências" : "Ver identificados"}
      </Button>
    </div>
    {loading ? <p role="status">Carregando camisas…</p> : error ? <p role="alert">{error}</p> : !visible.length ?
      <p role="status">Nenhum atleta nesta lista.</p> : <>
      {selected && <Verification key={selected.fixtureId + selected.athleteId} row={selected} url={url} refresh={refresh} />}
      <Table>
        <TableHeader><TableRow><TableHead>Partida e equipe</TableHead><TableHead>Camisa</TableHead>
          <TableHead>Avaliações e avaliadores</TableHead><TableHead>Identificação</TableHead></TableRow></TableHeader>
        <TableBody>{visible.map(row => <TableRow key={row.fixtureId + row.athleteId}>
          <TableCell><Link className="underline" href={`/dashboard/futebol/captacao/competicoes/jogos/${row.fixtureId}`}>{row.match}</Link><br />{row.team}</TableCell>
          <TableCell>{row.shirtNumber} · {row.name}</TableCell>
          <TableCell>{row.evaluators.length} · {row.evaluators.join(", ") || "Sem avaliações"}</TableCell>
          <TableCell>{labels[row.status]}
            {row.duplicate ? <p>Camisa repetida. Confira a escalação antes de vincular.</p> : !identified &&
              <Button variant="outline" className="block min-h-11" onClick={() => setSelected(row)}>Conferir</Button>}
          </TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </>}
  </PageSection>;
}
