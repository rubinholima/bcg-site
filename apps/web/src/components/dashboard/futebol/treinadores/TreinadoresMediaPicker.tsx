"use client";

import { BCG_TV_VIDEO_MAX_HINT, BCG_TV_VIDEO_MAX_MESSAGE, exceedsMediaVideoLimit } from "@/lib/bcg-tv-media-upload-limits";
import { appendMediaTenant } from "@/lib/media-placeholders";
import { useRef, useState } from "react";
import { ExternalLink, Loader2, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MediaPicker } from "@/components/dashboard/MediaPicker";
import { getDashboardMediaThumbSrc } from "@/lib/media-url";

const SIZE_KEY = "futebol_treinadores" as const;
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ACCEPT =
  "application/pdf,image/png,image/jpeg,image/jpg,image/webp,video/mp4,video/webm,.pdf,.png,.jpg,.jpeg,.webp,.mp4,.webm";

interface Props {
  tenantId: string;
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  label?: string;
}

export function TreinadoresMediaPicker({ tenantId, value, onChange, disabled, label = "Anexo" }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadError(null);
    if (!tenantId?.trim()) {
      setUploadError("Selecione a empresa antes de enviar.");
      return;
    }
    if (exceedsMediaVideoLimit(file)) {
      setUploadError(BCG_TV_VIDEO_MAX_MESSAGE);
      return;
    }
    if (file.size > MAX_FILE_SIZE) {
      setUploadError("Máximo de 50 MiB para PDF ou imagem.");
      return;
    }

    const allowed =
      file.type === "application/pdf" ||
      file.type.startsWith("image/") ||
      file.type.startsWith("video/") ||
      /\.(pdf|png|jpe?g|webp|mp4|webm)$/i.test(file.name);
    if (!allowed) {
      setUploadError("Use PDF, imagem ou vídeo (MP4/WebM).");
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("sizeKey", SIZE_KEY);
      appendMediaTenant(formData, SIZE_KEY, tenantId);
      if (file.name.trim()) formData.append("displayName", file.name.trim());

      const res = await fetch("/api/media", { method: "POST", credentials: "include", body: formData });
      const data = (await res.json()) as { url?: string; message?: string; error?: string };
      if (!res.ok || !data?.url) {
        setUploadError(data?.message ?? data?.error ?? "Erro ao enviar arquivo.");
        return;
      }
      onChange(data.url);
      setRefreshKey((k) => k + 1);
    } catch {
      setUploadError("Erro de conexão ao enviar.");
    } finally {
      setUploading(false);
    }
  };

  const fileUrl = value ? getDashboardMediaThumbSrc(value) || value : "";

  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <MediaPicker
            tenantId={tenantId}
            key={refreshKey}
            sizeKey={SIZE_KEY}
            allowAllFolders
            uploadFolderHint={SIZE_KEY}
            value={value}
            onChange={onChange}
            placeholder="Escolher da mídia"
            disabled={disabled || uploading}
          />
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <input ref={fileInputRef} type="file" accept={ACCEPT} className="hidden" onChange={handleUpload} />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
            Enviar
          </Button>
          {value ? (
            <>
              {fileUrl ? (
                <Button type="button" variant="outline" size="sm" asChild>
                  <a href={fileUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="mr-2 h-4 w-4" />
                    Abrir
                  </a>
                </Button>
              ) : null}
              <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange("")}>
                <X className="mr-2 h-4 w-4" />
                Remover
              </Button>
            </>
          ) : null}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{BCG_TV_VIDEO_MAX_HINT}</p>
      {uploadError ? <p className="text-xs text-destructive">{uploadError}</p> : null}
    </div>
  );
}
