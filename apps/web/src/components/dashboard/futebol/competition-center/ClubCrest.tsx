"use client";

import { useState } from "react";
import { Shield } from "lucide-react";
import { api } from "@/lib/api";
import { getPublicImageUrl } from "@/lib/media-url";
import { Button } from "@/components/ui/button";

export type Club = { id: string; name: string; state?: string | null; crestUrl?: string | null; groupId?: string | null };

export function ClubCrest({ url, large }: { url?: string | null; large?: boolean }) {
  const [failed, setFailed] = useState("");
  const src = getPublicImageUrl(url);
  const size = large ? "size-9 sm:size-14" : "size-6";
  return !src || failed === src
    ? <Shield aria-hidden className={size + " shrink-0 text-muted-foreground"} />
    : <img src={src} alt="" className={size + " shrink-0 object-contain"} onError={() => setFailed(src)} />;
}

export function CrestRegistration({ club, competitionId, refresh }: { club: Club; competitionId: string; refresh: () => void }) {
  const [url, setUrl] = useState(club.crestUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <li className="flex gap-2 border-b border-border py-2">
      <ClubCrest url={url} />
      <details className="min-w-0 flex-1">
        <summary className="min-h-11 cursor-pointer text-foreground">{club.name} {club.state} · Escudo</summary>
        <form className="space-y-2" onSubmit={async e => {
          e.preventDefault();
          const form = e.currentTarget;
          const body = new FormData(form);
          setBusy(true);
          try {
            const res = await api.postForm<{ crestUrl: string }>(`/captacao/competitions/${competitionId}/clubs/${club.id}/crest`, body);
            setUrl(res.data.crestUrl);
            setMessage("Escudo registrado.");
            form.reset();
            refresh();
          } catch { setMessage("Falha ao registrar. Confira a imagem e tente novamente."); }
          finally { setBusy(false); }
        }}>
          <input type="file" name="file" required className="block w-full" accept="image/png,image/jpeg,image/webp" aria-label="Escudo até 2 MB" />
          <label className="block"><input type="checkbox" name="authorized" value="true" required /> Conferi a identidade do clube e a autorização para uso deste escudo institucional.</label>
          <Button disabled={busy}>Salvar escudo · até 2 MB</Button>
          <p role="status">{message}</p>
        </form>
      </details>
    </li>
  );
}
