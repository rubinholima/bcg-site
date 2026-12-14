"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { displayedVideoRect } from "@/lib/analysis-studio-completion";
import { adjustLineEnd, adjustRect } from "@/lib/analysis-studio-083";
import { clientToVideoNorm, resizeCircle } from "@/lib/analysis-studio-082";
import type { TacticalVectorDocument, TacticalVectorObject } from "@/lib/analysis-tactical-vector";

type Props = {
  active: boolean;
  show: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  value: TacticalVectorDocument;
  onChange: (doc: TacticalVectorDocument) => void;
  playback: TacticalVectorDocument | null;
  toolbarHost?: HTMLElement | null;
};

export function AnalysisVideoFrameLayer({ active, show, videoRef, value, onChange, playback, toolbarHost }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [tool, setTool] = useState<"select" | "line" | "arrow" | "circle" | "rect" | "text">("select");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [box, setBox] = useState({ width: 0, height: 0, videoWidth: 0, videoHeight: 0 });
  const objects = active ? value.objects : playback?.objects ?? [];

  useEffect(() => {
    const host = hostRef.current;
    const video = videoRef.current;
    if (!host) return;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      setBox({
        width: rect.width,
        height: rect.height,
        videoWidth: video?.videoWidth || 0,
        videoHeight: video?.videoHeight || 0,
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    video?.addEventListener("loadedmetadata", measure);
    return () => {
      observer.disconnect();
      video?.removeEventListener("loadedmetadata", measure);
    };
  }, [videoRef, active, show]);

  const frame = useMemo(() => {
    const source = {
      width: box.videoWidth || box.width || 16,
      height: box.videoHeight || box.height || 9,
    };
    return displayedVideoRect(box, source);
  }, [box]);

  if (!show && !active) return null;

  function pointFromEvent(event: React.PointerEvent) {
    const host = hostRef.current?.getBoundingClientRect();
    if (!host) return null;
    const video = videoRef.current;
    const box = { width: host.width, height: host.height };
    const source = { width: video?.videoWidth || box.width || 16, height: video?.videoHeight || box.height || 9 };
    const next = displayedVideoRect(box, source);
    return clientToVideoNorm({ x: event.clientX - host.left, y: event.clientY - host.top }, next);
  }

  function onPointerDown(event: React.PointerEvent) {
    if (!active) return;
    const point = pointFromEvent(event);
    if (!point) return;
    if (tool === "select" && selectedId) {
      const current = value.objects.find((item) => item.id === selectedId);
      if (!current) return;
      onChange({
        ...value,
        objects: value.objects.map((item) => {
          if (item.id !== selectedId) return item;
          if (item.type === "circle" || item.type === "ellipse") return { ...item, ...resizeCircle(item, point) };
          if (item.type === "line" || item.type === "arrow" || item.type === "dashedLine" || item.type === "curvedArrow" || item.type === "dashedArrow") {
            const endDistance = Math.hypot(point.x - item.x2, point.y - item.y2);
            const startDistance = Math.hypot(point.x - item.x1, point.y - item.y1);
            return adjustLineEnd(item, endDistance < startDistance ? "end" : "start", point);
          }
          if (item.type === "rect" || item.type === "zone") return adjustRect(item, point);
          if (item.type === "polygon") {
            const index = item.points.reduce((best, vertex, currentIndex) => {
              const distance = Math.hypot(point.x - vertex.x, point.y - vertex.y);
              return distance < best.distance ? { index: currentIndex, distance } : best;
            }, { index: 0, distance: Number.POSITIVE_INFINITY }).index;
            return { ...item, points: item.points.map((vertex, currentIndex) => currentIndex === index ? point : vertex) };
          }
          if (item.type === "text") return { ...item, fontSize: Math.max(1.5, Math.abs(point.y - item.y) * 30) };
          return item;
        }),
      });
      return;
    }
    const id = `v-${Date.now()}`;
    let created: TacticalVectorObject | null = null;
    if (tool === "line" || tool === "arrow") {
      created = { id, type: tool, color: "#fbbf24", strokeWidth: 3, x1: point.x, y1: point.y, x2: point.x + 0.12, y2: point.y };
    } else if (tool === "circle") {
      created = { id, type: "circle", cx: point.x, cy: point.y, rx: 0.06, ry: 0.06, color: "#fbbf24", fill: "#fbbf24", opacity: 0.25 };
    } else if (tool === "rect") {
      created = { id, type: "rect", x: point.x, y: point.y, w: 0.16, h: 0.1, color: "#fbbf24", fill: "#fbbf24", opacity: 0.2 };
    } else if (tool === "text" && draft.trim()) {
      created = { id, type: "text", x: point.x, y: point.y, text: draft.trim(), color: "#ffffff", fontSize: 4 };
    }
    if (created) onChange({ ...value, objects: [...value.objects, created] });
  }

  const toolbar = active ? (
    <div className="flex flex-wrap gap-1">
      {(["select", "line", "arrow", "circle", "rect", "text"] as const).map((item) => (
        <Button key={item} type="button" size="sm" variant={tool === item ? "default" : "outline"} onClick={() => setTool(item)}>
          {item}
        </Button>
      ))}
      <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Texto" className="h-8 w-24 rounded border border-[#344155] bg-[#243247] px-2 text-xs text-[#F1F5F9]" />
    </div>
  ) : null;

  return (
    <div ref={hostRef} className="pointer-events-none absolute inset-0">
      {toolbar && toolbarHost ? createPortal(toolbar, toolbarHost) : null}
      <svg
        className={active ? "pointer-events-auto absolute" : "absolute"}
        style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        onPointerDown={(event) => {
          if (active) event.currentTarget.setPointerCapture(event.pointerId);
          onPointerDown(event);
        }}
      >
        {objects.map((object) => {
          if (
            object.type === "line" ||
            object.type === "arrow" ||
            object.type === "dashedLine" ||
            object.type === "curvedArrow" ||
            object.type === "dashedArrow"
          ) {
            const dashed = object.type === "dashedLine" || object.type === "dashedArrow";
            const select = () => setSelectedId(object.id);
            if (object.type === "curvedArrow" && object.cx != null && object.cy != null) {
              return (
                <path
                  key={object.id}
                  d={`M ${object.x1} ${object.y1} Q ${object.cx} ${object.cy} ${object.x2} ${object.y2}`}
                  fill="none"
                  stroke={object.color}
                  strokeWidth={0.008}
                  onClick={select}
                />
              );
            }
            return (
              <line
                key={object.id}
                x1={object.x1}
                y1={object.y1}
                x2={object.x2}
                y2={object.y2}
                stroke={object.color}
                strokeWidth={0.008}
                strokeDasharray={dashed ? "0.02 0.012" : undefined}
                onClick={select}
              />
            );
          }
          if (object.type === "freehand" && object.points.length > 1) {
            const d = object.points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
            return (
              <path
                key={object.id}
                d={d}
                fill="none"
                stroke={object.color}
                strokeWidth={0.008}
                strokeLinecap="round"
                strokeLinejoin="round"
                onClick={() => setSelectedId(object.id)}
              />
            );
          }
          if (object.type === "polygon" && object.points.length > 1) {
            return (
              <polygon
                key={object.id}
                points={object.points.map((point) => `${point.x},${point.y}`).join(" ")}
                fill={object.fill ?? "transparent"}
                fillOpacity={object.opacity ?? 0.2}
                stroke={object.color}
                strokeWidth={0.008}
                onClick={() => setSelectedId(object.id)}
              />
            );
          }
          if (object.type === "playerOur" || object.type === "playerOpp" || object.type === "ball" || object.type === "marker") {
            const color = object.type === "playerOpp" ? "#fca5a5" : object.type === "ball" ? "#f8fafc" : object.type === "marker" ? object.color : "#86efac";
            const label = object.type === "marker" ? String(object.n) : object.type === "ball" ? "" : object.number || object.label || "";
            return (
              <g key={object.id} onClick={() => setSelectedId(object.id)}>
                <circle cx={object.x} cy={object.y} r={object.type === "ball" ? 0.012 : 0.018} fill={color} />
                {label ? (
                  <text x={object.x + 0.02} y={object.y} fill={color} fontSize={0.03}>
                    {label}
                  </text>
                ) : null}
              </g>
            );
          }
          if (object.type === "circle" || object.type === "ellipse") {
            return (
              <ellipse
                key={object.id}
                cx={object.cx}
                cy={object.cy}
                rx={object.rx}
                ry={object.ry}
                fill={object.fill ?? "none"}
                fillOpacity={object.opacity ?? 0.25}
                stroke={object.color}
                onClick={() => setSelectedId(object.id)}
              />
            );
          }
          if (object.type === "rect" || object.type === "zone") {
            return (
              <rect
                key={object.id}
                x={object.x}
                y={object.y}
                width={object.w}
                height={object.h}
                fill={object.color}
                fillOpacity={"opacity" in object ? object.opacity ?? 0.25 : 0.25}
                onClick={() => setSelectedId(object.id)}
              />
            );
          }
          if (object.type === "text") {
            return (
              <text key={object.id} x={object.x} y={object.y} fill={object.color} fontSize={0.04}>
                {object.text}
              </text>
            );
          }
          return null;
        })}
      </svg>
    </div>
  );
}
