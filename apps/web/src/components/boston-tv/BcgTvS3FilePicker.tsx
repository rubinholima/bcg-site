"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Upload, X } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ModalNativeSelect } from "@/components/ui/modal-native-select";
import {
  appendMediaTenant,
  MEDIA_PLACEHOLDER_KEYS,
  MEDIA_PLACEHOLDER_SIZES,
  type MediaItem,
  type MediaPlaceholderSizeKey,
} from "@/lib/media-placeholders";
import { mediaKeyFromStoredUrl } from "@/lib/media-url";
import { displayNameFromUploadFilename, isOpaqueStorageFilename } from "@/lib/upload-display-name";
import {
  filterMediaByKind,
  mediaFolderFromKey,
  type MediaFileKind,
} from "@/lib/media-file-kind";
import {
  BCG_TV_VIDEO_MAX_BYTES,
  BCG_TV_VIDEO_MAX_HINT,
  BCG_TV_VIDEO_MAX_MESSAGE,
} from "@/lib/bcg-tv-media-upload-limits";

const ALL_FOLDERS = "__all__";
const NONE_VALUE = "__none__";
const DEFAULT_FOLDER: MediaPlaceholderSizeKey = "bcg_tv";

const SKIP_FOLDERS = new Set<MediaPlaceholderSizeKey>([
  "hino",
  "imprensa_docs",
  "rh_documentos",
]);

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;

interface BcgTvS3FilePickerProps {
  tenantId: string;
  kind: MediaFileKind;
  value: string;
  onChange: (url: string) => void;
  className?: string;
}

function itemMatchesValue(item: MediaItem, value: string): boolean {
  const v = value.trim();
  if (!v) return false;
  if (item.url === v) return true;
  const valueKey = mediaKeyFromStoredUrl(v);
  const itemKey = mediaKeyFromStoredUrl(item.url) ?? item.key;
  return Boolean(valueKey && itemKey && valueKey === itemKey);
}

function fileLabel(item: MediaItem): string {
  if (item.displayName?.trim()) return item.displayName.trim();
  const base = item.key.split("/").pop() ?? "";
  if (!base || isOpaqueStorageFilename(base)) return "Sem nome";
  return base;
}

function folderOptions(): Array<{ value: string; label: string }> {
  const opts = MEDIA_PLACEHOLDER_KEYS.filter((k) => !SKIP_FOLDERS.has(k)).map((k) => ({
    value: k,
    label: MEDIA_PLACEHOLDER_SIZES[k].label,
  }));
  return [{ value: ALL_FOLDERS, label: "Todas as pastas" }, ...opts];
}

export function BcgTvS3FilePicker({ tenantId, kind, value, onChange, className }: BcgTvS3FilePickerProps) {
  const [folder, setFolder] = useState<string>(DEFAULT_FOLDER);
  const [items, setItems] = useState<MediaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [openNonce, setOpenNonce] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadFolder =
    folder === ALL_FOLDERS || !MEDIA_PLACEHOLDER_KEYS.includes(folder as MediaPlaceholderSizeKey)
      ? DEFAULT_FOLDER
      : folder;

  useEffect(() => {
    if (!value.trim()) return;
    const key = mediaKeyFromStoredUrl(value);
    if (!key?.startsWith("media/")) return;
    const detected = mediaFolderFromKey(key);
    if (folder === ALL_FOLDERS || folder === detected) return;
    setFolder(detected);
  }, [value, folder]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => setLoading(true));
    const qs =
      folder === ALL_FOLDERS
        ? "?all=1"
        : `?sizeKey=${encodeURIComponent(folder)}`;
    fetch(`/api/media${qs}&tenantId=${encodeURIComponent(tenantId)}`, { credentials: "include", cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { items: [] }))
      .then((data: { items: MediaItem[] }) => {
        if (cancelled) return;
        const raw = (data.items ?? []).filter((item) => item.key.startsWith("media/"));
        setItems(filterMediaByKind(raw, kind));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [folder, kind, openNonce, tenantId]);

  const matchedItem = useMemo(
    () => items.find((item) => itemMatchesValue(item, value)),
    [items, value],
  );
  const orphanValue = value.trim() && !matchedItem ? value.trim() : null;
  const selectValue = matchedItem?.url ?? orphanValue ?? NONE_VALUE;

  const kindLabel = kind === "image" ? "Imagem" : "Vídeo";

  const fileOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: NONE_VALUE, label: "Nenhum" },
    ];
    if (orphanValue) {
      opts.push({
        value: orphanValue,
        label: `${fileLabel({ key: orphanValue, url: orphanValue, size: 0, lastModified: "" })} (atual)`,
      });
    }
    for (const item of items) {
      opts.push({
        value: item.url,
        label:
          folder === ALL_FOLDERS
            ? `${mediaFolderFromKey(item.key)} / ${fileLabel(item)}`
            : fileLabel(item),
      });
    }
    return opts;
  }, [items, orphanValue, folder]);

  const handleUpload = async (file: File) => {
    setUploadError(null);
    if (kind === "image") {
      if (file.size > MAX_IMAGE_SIZE) {
        setUploadError("Imagem muito grande. Máximo 10 MB.");
        return;
      }
      const ok = ["image/png", "image/jpeg", "image/jpg", "image/webp", "image/svg+xml"].includes(
        file.type,
      );
      if (!ok) {
        setUploadError("Formato inválido. Use PNG, JPG, WebP ou SVG.");
        return;
      }
    } else {
      if (file.size > BCG_TV_VIDEO_MAX_BYTES) {
        setUploadError(BCG_TV_VIDEO_MAX_MESSAGE);
        return;
      }
      const ok =
        file.type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(file.name);
      if (!ok) {
        setUploadError("Formato inválido. Use MP4, WebM ou MOV.");
        return;
      }
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("sizeKey", uploadFolder);
      appendMediaTenant(formData, uploadFolder as MediaPlaceholderSizeKey, tenantId);
      const autoName = displayNameFromUploadFilename(file.name);
      if (autoName) formData.append("displayName", autoName);
      const res = await fetch("/api/media", { method: "POST", credentials: "include", body: formData });
      const contentType = res.headers.get("content-type") ?? "";
      let data: { url?: string; message?: string; error?: string } = {};
      if (contentType.includes("application/json")) {
        data = (await res.json()) as typeof data;
      } else if (res.status === 413) {
        setUploadError("Arquivo grande demais para o servidor (limite de upload).");
        return;
      } else {
        setUploadError(`Erro HTTP ${res.status} ao enviar arquivo.`);
        return;
      }
      if (!res.ok) {
        const raw = data.message ?? data.error ?? "Erro ao enviar arquivo.";
        const msg =
          typeof raw === "string" && /unexpected end of form/i.test(raw)
            ? "Upload interrompido (arquivo grande demais para o limite do servidor). " +
              BCG_TV_VIDEO_MAX_HINT
            : raw;
        setUploadError(msg);
        return;
      }
      if (data.url) {
        onChange(data.url);
        setFolder(uploadFolder);
        setOpenNonce((n) => n + 1);
      }
    } catch {
      setUploadError("Erro de conexão. Verifique se a API está rodando.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const accept =
    kind === "image"
      ? "image/png,image/jpeg,image/webp,image/svg+xml"
      : "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov";

  return (
    <div className={`space-y-3 ${className ?? ""}`}>
      {uploadError ? <p className="text-xs text-destructive">{uploadError}</p> : null}

      <div className="space-y-2">
        <Label>Pasta no arquivo</Label>
        <ModalNativeSelect
          value={folder}
          onChange={setFolder}
          disabled={loading || uploading}
          placeholder="Escolher pasta…"
          options={folderOptions()}
        />
      </div>

      <div className="space-y-2">
        <Label>{kindLabel}</Label>
        {kind === "video" ? (
          <p className="text-xs text-muted-foreground">{BCG_TV_VIDEO_MAX_HINT}</p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <ModalNativeSelect
            value={selectValue}
            onFocus={() => setOpenNonce((n) => n + 1)}
            onChange={(v) => onChange(v === NONE_VALUE ? "" : v)}
            disabled={loading || uploading}
            placeholder={
              loading
                ? "Carregando arquivos…"
                : `Escolher ${kind === "image" ? "imagem" : "vídeo"}…`
            }
            options={fileOptions}
            className="min-w-0 flex-1"
          />
          {value.trim() ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] shrink-0"
              onClick={() => onChange("")}
            >
              <X className="mr-1 h-4 w-4" />
              Limpar
            </Button>
          ) : null}
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept={accept}
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUpload(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-[44px] shrink-0"
              disabled={loading || uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="mr-2 h-4 w-4" />
              {uploading ? "Enviando…" : kind === "image" ? "Enviar imagem" : "Enviar vídeo"}
            </Button>
          </>
        </div>
        {!loading && items.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Nenhum {kind === "image" ? "arquivo de imagem" : "vídeo"} nesta pasta — escolha outra pasta ou use{" "}
            <strong>{kind === "image" ? "Enviar imagem" : "Enviar vídeo"}</strong>.
            {folder !== uploadFolder ? (
              <> Novos uploads vão para <strong>{MEDIA_PLACEHOLDER_SIZES[uploadFolder as MediaPlaceholderSizeKey]?.label ?? uploadFolder}</strong>.</>
            ) : null}
          </p>
        ) : null}
      </div>
    </div>
  );
}
