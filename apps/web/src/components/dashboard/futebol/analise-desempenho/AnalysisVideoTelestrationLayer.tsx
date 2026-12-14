"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eraser, Loader2, Pencil, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { clientToVideoNorm } from "@/lib/analysis-studio-082";
import { displayedVideoRect } from "@/lib/analysis-studio-completion";
import { cn } from "@/lib/utils";

type Stroke = {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
};

type CanvasProps = {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  toolActive: boolean;
  strokes: Stroke[];
  setStrokes: React.Dispatch<React.SetStateAction<Stroke[]>>;
};

export function AnalysisVideoTelestrationCanvas({
  videoRef,
  toolActive,
  strokes,
  setStrokes,
}: CanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drawing, setDrawing] = useState(false);
  const [current, setCurrent] = useState<Stroke | null>(null);

  const syncCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const rect = video.getBoundingClientRect();
    if (rect.width < 2) return;
    canvas.width = Math.floor(rect.width);
    canvas.height = Math.floor(rect.height);
  }, [videoRef]);

  useEffect(() => {
    const paint = () => {
      syncCanvasSize();
      redraw(current ? [...strokes, current] : strokes);
    };
    paint();
    window.addEventListener("resize", paint);
    const video = videoRef.current;
    const observer = video && typeof ResizeObserver !== "undefined" ? new ResizeObserver(paint) : null;
    if (video && observer) observer.observe(video);
    video?.addEventListener("loadedmetadata", paint);
    return () => {
      window.removeEventListener("resize", paint);
      observer?.disconnect();
      video?.removeEventListener("loadedmetadata", paint);
    };
  }, [syncCanvasSize, strokes, current, videoRef]);

  function contentBox(canvas: HTMLCanvasElement) {
    const video = videoRef.current;
    const source =
      video && video.videoWidth > 0 && video.videoHeight > 0
        ? { width: video.videoWidth, height: video.videoHeight }
        : { width: canvas.width || 16, height: canvas.height || 9 };
    return displayedVideoRect({ width: canvas.width, height: canvas.height }, source);
  }

  function redraw(list: Stroke[]) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const content = contentBox(canvas);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of list) {
      if (s.points.length < 2) continue;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(content.x + s.points[0].x * content.width, content.y + s.points[0].y * content.height);
      for (let i = 1; i < s.points.length; i++) {
        ctx.lineTo(content.x + s.points[i].x * content.width, content.y + s.points[i].y * content.height);
      }
      ctx.stroke();
    }
  }

  useEffect(() => {
    redraw(current ? [...strokes, current] : strokes);
  }, [strokes, current]);

  function pointerPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const video = videoRef.current;
    const source =
      video && video.videoWidth > 0 && video.videoHeight > 0
        ? { width: video.videoWidth, height: video.videoHeight }
        : { width: rect.width || 16, height: rect.height || 9 };
    const content = displayedVideoRect(rect, source);
    return clientToVideoNorm({ x: e.clientX - rect.left, y: e.clientY - rect.top }, content);
  }

  return (
    <canvas
      ref={canvasRef}
      className={cn(
        "absolute inset-0 z-10 h-full w-full",
        toolActive ? "cursor-crosshair" : "pointer-events-none",
      )}
      onPointerDown={(e) => {
        if (!toolActive) return;
        const point = pointerPos(e);
        if (!point) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrawing(true);
        setCurrent({ color: "#60a5fa", width: 3, points: [point] });
      }}
      onPointerMove={(e) => {
        if (!drawing || !current) return;
        const point = pointerPos(e);
        if (!point) return;
        setCurrent({ ...current, points: [...current.points, point] });
      }}
      onPointerUp={() => {
        if (!current) return;
        setDrawing(false);
        setStrokes((prev) => [...prev, current]);
        setCurrent(null);
      }}
    />
  );
}

type ToolbarProps = {
  sessionId: string;
  videoSourceId: string;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  toolActive: boolean;
  setToolActive: (v: boolean | ((p: boolean) => boolean)) => void;
  strokes: Stroke[];
  setStrokes: React.Dispatch<React.SetStateAction<Stroke[]>>;
  onSaved?: () => void;
};

export function AnalysisVideoTelestrationToolbar({
  sessionId,
  videoSourceId,
  videoRef,
  toolActive,
  setToolActive,
  strokes,
  setStrokes,
  onSaved,
}: ToolbarProps) {
  const [saving, setSaving] = useState(false);

  async function saveDrawing() {
    const video = videoRef.current;
    if (!video || strokes.length === 0) return;
    setSaving(true);
    try {
      await api.post(`/performance-analysis/sessions/${sessionId}/video-annotations`, {
        videoSourceId,
        startMs: Math.round(video.currentTime * 1000),
        strokes,
        label: "Telestracao",
      });
      setStrokes([]);
      onSaved?.();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="button"
        size="sm"
        variant={toolActive ? "default" : "outline"}
        onClick={() => setToolActive((v) => !v)}
      >
        <Pencil className="mr-1 h-4 w-4" />
        Desenhar jogada
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={!strokes.length} onClick={() => setStrokes([])}>
        <Eraser className="mr-1 h-4 w-4" />
        Limpar
      </Button>
      <Button type="button" size="sm" disabled={saving || strokes.length === 0} onClick={() => void saveDrawing()}>
        {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Save className="mr-1 h-4 w-4" />}
        Salvar no vídeo
      </Button>
    </div>
  );
}

export type { Stroke as AnalysisVideoStroke };
