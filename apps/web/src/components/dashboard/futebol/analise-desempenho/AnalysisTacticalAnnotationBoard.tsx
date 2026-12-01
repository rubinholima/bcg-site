"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { adjustLineEnd, adjustPolygonVertex, adjustRect } from "@/lib/analysis-studio-083";
import { clientToSvgNorm, redoDocument, undoDocument, vx, vy } from "@/lib/analysis-studio-pointer";
import { cn } from "@/lib/utils";
import {
  emptyTacticalDocument,
  type TacticalTool,
  type TacticalVectorDocument,
  type TacticalVectorObject,
  uid,
} from "@/lib/analysis-tactical-vector";

type Props = {
  value: TacticalVectorDocument;
  onChange: (doc: TacticalVectorDocument) => void;
  readOnly?: boolean;
  className?: string;
};

const TOOLS: Array<{ id: TacticalTool; label: string }> = [
  { id: "select", label: "Sel." },
  { id: "freehand", label: "Mão" },
  { id: "line", label: "Linha" },
  { id: "dashedLine", label: "Tracejada" },
  { id: "arrow", label: "Seta" },
  { id: "curvedArrow", label: "Seta curva" },
  { id: "dashedArrow", label: "Seta tracejada" },
  { id: "circle", label: "Círculo" },
  { id: "ellipse", label: "Elipse" },
  { id: "rect", label: "Retângulo" },
  { id: "polygon", label: "Polígono" },
  { id: "zone", label: "Zona" },
  { id: "playerOur", label: "Nosso" },
  { id: "playerOpp", label: "Adv." },
  { id: "marker", label: "Número" },
  { id: "text", label: "Texto" },
  { id: "ball", label: "Bola" },
];

function shiftObject(obj: TacticalVectorObject, dx: number, dy: number): TacticalVectorObject {
  if (obj.type === "freehand" || obj.type === "polygon") {
    return { ...obj, points: obj.points.map((pt) => ({ x: pt.x + dx, y: pt.y + dy })) };
  }
  if (obj.type === "arrow" || obj.type === "line" || obj.type === "dashedLine" || obj.type === "curvedArrow" || obj.type === "dashedArrow") {
    return { ...obj, x1: obj.x1 + dx, y1: obj.y1 + dy, x2: obj.x2 + dx, y2: obj.y2 + dy };
  }
  if (obj.type === "circle" || obj.type === "ellipse") {
    return { ...obj, cx: obj.cx + dx, cy: obj.cy + dy };
  }
  if ("x" in obj && "y" in obj) return { ...obj, x: obj.x + dx, y: obj.y + dy };
  return obj;
}

export function AnalysisTacticalAnnotationBoard({ value, onChange, readOnly, className }: Props) {
  const [tool, setTool] = useState<TacticalTool>("select");
  const [color, setColor] = useState("#fbbf24");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [freehand, setFreehand] = useState<Array<{ x: number; y: number }>>([]);
  const [pendingLine, setPendingLine] = useState<{ x: number; y: number } | null>(null);
  const [polygon, setPolygon] = useState<Array<{ x: number; y: number }>>([]);
  const [draft, setDraft] = useState("");
  const [markerN, setMarkerN] = useState(1);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [handleDrag, setHandleDrag] = useState<{ id: string; handle: string } | null>(null);
  const [history, setHistory] = useState<TacticalVectorDocument[]>([]);
  const [redoStack, setRedoStack] = useState<TacticalVectorDocument[]>([]);
  const [clearOpen, setClearOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  const objects = value.objects;

  const toNorm = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    return clientToSvgNorm({ clientX, clientY, rect });
  }, []);

  const commit = useCallback(
    (next: TacticalVectorDocument) => {
      setHistory((h) => [...h.slice(-40), value]);
      setRedoStack([]);
      onChange(next);
    },
    [onChange, value],
  );

  const undo = () => {
    const undone = undoDocument(history, value, redoStack);
    if (!undone) return;
    setRedoStack(undone.redo);
    setHistory(undone.history);
    onChange(undone.current);
  };

  const redo = () => {
    const redone = redoDocument(history, value, redoStack);
    if (!redone) return;
    setHistory(redone.history);
    setRedoStack(redone.redo);
    onChange(redone.current);
  };

  const addObject = (obj: TacticalVectorObject) => {
    commit({ ...value, objects: [...objects, obj] });
  };

  const removeSelected = () => {
    if (!selectedId) return;
    commit({ ...value, objects: objects.filter((o) => o.id !== selectedId) });
    setSelectedId(null);
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (readOnly) return;
    const p = toNorm(e.clientX, e.clientY);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (tool === "select") {
      if (selectedId) setDrag({ id: selectedId, x: p.x, y: p.y });
      return;
    }
    if (tool === "freehand") {
      setFreehand([p]);
      return;
    }
    if (tool === "arrow" || tool === "line" || tool === "dashedLine" || tool === "curvedArrow" || tool === "dashedArrow") {
      if (!pendingLine) setPendingLine(p);
      else {
        addObject({
          id: uid(),
          type: tool,
          color,
          strokeWidth: 3,
          x1: pendingLine.x,
          y1: pendingLine.y,
          x2: p.x,
          y2: p.y,
        });
        setPendingLine(null);
      }
      return;
    }
    if (tool === "circle" || tool === "ellipse") {
      addObject({
        id: uid(),
        type: tool,
        cx: p.x,
        cy: p.y,
        rx: tool === "ellipse" ? 0.08 : 0.05,
        ry: tool === "ellipse" ? 0.05 : 0.05,
        color,
        fill: color,
        opacity: 0.25,
      });
      return;
    }
    if (tool === "rect") {
      addObject({ id: uid(), type: "rect", x: p.x - 0.06, y: p.y - 0.04, w: 0.12, h: 0.08, color, fill: color, opacity: 0.2 });
      return;
    }
    if (tool === "polygon") {
      setPolygon((pts) => [...pts, p]);
      return;
    }
    if (tool === "playerOur" || tool === "playerOpp") {
      const label = draft.trim();
      addObject({
        id: uid(),
        type: tool,
        x: p.x,
        y: p.y,
        number: label.match(/^\d+/)?.[0],
        label: label || undefined,
      });
      return;
    }
    if (tool === "ball") {
      addObject({ id: uid(), type: "ball", x: p.x, y: p.y, color: "#ffffff" });
      return;
    }
    if (tool === "zone") {
      addObject({
        id: uid(),
        type: "zone",
        x: p.x - 0.08,
        y: p.y - 0.06,
        w: 0.16,
        h: 0.12,
        color,
        opacity: 0.35,
      });
      return;
    }
    if (tool === "marker") {
      addObject({ id: uid(), type: "marker", x: p.x, y: p.y, n: markerN, color });
      setMarkerN((n) => n + 1);
      return;
    }
    if (tool === "text") {
      const text = draft.trim();
      if (text) addObject({ id: uid(), type: "text", x: p.x, y: p.y, text, color });
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const p = toNorm(e.clientX, e.clientY);
    if (!p) return;
    if (handleDrag) {
      onChange({
        ...value,
        objects: objects.map((obj) => {
          if (obj.id !== handleDrag.id) return obj;
          if ((obj.type === "line" || obj.type === "arrow" || obj.type === "dashedLine" || obj.type === "curvedArrow" || obj.type === "dashedArrow") && (handleDrag.handle === "start" || handleDrag.handle === "end" || handleDrag.handle === "control")) {
            return adjustLineEnd(obj, handleDrag.handle, p);
          }
          if ((obj.type === "polygon" || obj.type === "freehand") && handleDrag.handle.startsWith("v")) {
            return { ...obj, points: adjustPolygonVertex(obj.points, Number(handleDrag.handle.slice(1)), p) };
          }
          if ((obj.type === "rect" || obj.type === "zone") && handleDrag.handle === "corner") return adjustRect(obj, p);
          if ((obj.type === "circle" || obj.type === "ellipse") && handleDrag.handle === "radius") {
            return { ...obj, rx: Math.max(0.01, Math.abs(p.x - obj.cx)), ry: Math.max(0.01, Math.abs(p.y - obj.cy)) };
          }
          if (obj.type === "text" && handleDrag.handle === "size") return { ...obj, fontSize: Math.max(1.5, Math.abs(p.y - obj.y) * 30) };
          return obj;
        }),
      });
      return;
    }
    if (drag && tool === "select") {
      const dx = p.x - drag.x;
      const dy = p.y - drag.y;
      onChange({
        ...value,
        objects: objects.map((obj) => (obj.id === drag.id ? shiftObject(obj, dx, dy) : obj)),
      });
      setDrag({ id: drag.id, x: p.x, y: p.y });
      return;
    }
    if (tool !== "freehand" || freehand.length === 0) return;
    setFreehand((pts) => [...pts, p]);
  };

  const onPointerUp = () => {
    setDrag(null);
    setHandleDrag(null);
    if (tool === "freehand" && freehand.length > 1) {
      addObject({ id: uid(), type: "freehand", color, strokeWidth: 3, points: freehand });
    }
    setFreehand([]);
  };

  const renderObject = (o: TacticalVectorObject) => {
    const sel = selectedId === o.id;
    if (o.type === "freehand") {
      const d = o.points.map((pt, i) => `${i === 0 ? "M" : "L"} ${vx(pt.x)} ${vy(pt.y)}`).join(" ");
      return (
        <path
          key={o.id}
          d={d}
          fill="none"
          stroke={o.color}
          strokeWidth={o.strokeWidth}
          className={cn(sel && "opacity-90")}
          onClick={() => setSelectedId(o.id)}
        />
      );
    }
    if (o.type === "arrow" || o.type === "line" || o.type === "dashedLine" || o.type === "curvedArrow" || o.type === "dashedArrow") {
      const dashed = o.type === "dashedLine" || o.type === "dashedArrow";
      const arrow = o.type === "arrow" || o.type === "curvedArrow" || o.type === "dashedArrow";
        if (o.type === "curvedArrow") {
        const mx = vx(o.cx ?? (o.x1 + o.x2) / 2);
        const my = vy(o.cy ?? (o.y1 + o.y2) / 2 - 0.06);
        return (
          <path
            key={o.id}
            d={`M ${vx(o.x1)} ${vy(o.y1)} Q ${mx} ${my} ${vx(o.x2)} ${vy(o.y2)}`}
            fill="none"
            stroke={o.color}
            strokeWidth={o.strokeWidth}
            markerEnd="url(#arrow)"
            onClick={() => setSelectedId(o.id)}
          />
        );
      }
      return (
        <line
          key={o.id}
          x1={vx(o.x1)}
          y1={vy(o.y1)}
          x2={vx(o.x2)}
          y2={vy(o.y2)}
          stroke={o.color}
          strokeWidth={o.strokeWidth}
          strokeDasharray={dashed ? "2 1.2" : undefined}
          markerEnd={arrow ? "url(#arrow)" : undefined}
          onClick={() => setSelectedId(o.id)}
        />
      );
    }
    if (o.type === "circle" || o.type === "ellipse") {
      return (
        <ellipse
          key={o.id}
          cx={vx(o.cx)}
          cy={vy(o.cy)}
          rx={vx(o.rx)}
          ry={vy(o.ry)}
          fill={o.fill ?? "none"}
          fillOpacity={o.opacity ?? 0.25}
          stroke={o.color}
          onClick={() => setSelectedId(o.id)}
        />
      );
    }
    if (o.type === "rect") {
      return (
        <rect
          key={o.id}
          x={vx(o.x)}
          y={vy(o.y)}
          width={vx(o.w)}
          height={vy(o.h)}
          fill={o.fill ?? o.color}
          fillOpacity={o.opacity ?? 0.2}
          stroke={o.color}
          onClick={() => setSelectedId(o.id)}
        />
      );
    }
    if (o.type === "polygon") {
      const d = o.points.map((pt, i) => `${i === 0 ? "M" : "L"} ${vx(pt.x)} ${vy(pt.y)}`).join(" ");
      return (
        <path
          key={o.id}
          d={`${d} Z`}
          fill={o.fill ?? o.color}
          fillOpacity={o.opacity ?? 0.25}
          stroke={o.color}
          onClick={() => setSelectedId(o.id)}
        />
      );
    }
    if (o.type === "marker") {
      return (
        <g key={o.id} onClick={() => setSelectedId(o.id)}>
          <circle cx={vx(o.x)} cy={vy(o.y)} r={2.4} fill={o.color} />
          <text x={vx(o.x)} y={vy(o.y) + 0.8} textAnchor="middle" fontSize={2} fill="#111">
            {o.n}
          </text>
        </g>
      );
    }
    if (o.type === "playerOur" || o.type === "playerOpp") {
      return (
        <g key={o.id} onClick={() => setSelectedId(o.id)} className="cursor-pointer">
          <circle
            cx={vx(o.x)}
            cy={vy(o.y)}
            r={3.2}
            fill={o.type === "playerOur" ? "#22c55e" : "#ef4444"}
            stroke="#fff"
            strokeWidth={0.4}
          />
          <text x={vx(o.x)} y={vy(o.y) + 1} textAnchor="middle" fontSize={2.2} fill="#fff">
            {o.number ?? "•"}
          </text>
        </g>
      );
    }
    if (o.type === "ball") {
      return <circle key={o.id} cx={vx(o.x)} cy={vy(o.y)} r={1.8} fill={o.color ?? "#fff"} />;
    }
    if (o.type === "zone") {
      return (
        <rect
          key={o.id}
          x={vx(o.x)}
          y={vy(o.y)}
          width={vx(o.w)}
          height={vy(o.h)}
          fill={o.color}
          fillOpacity={o.opacity ?? 0.35}
          stroke={o.color}
        />
      );
    }
    if (o.type === "text") {
      return (
        <text key={o.id} x={vx(o.x)} y={vy(o.y)} fill={o.color} fontSize={o.fontSize ?? 2.5}>
          {o.text}
        </text>
      );
    }
    return null;
  };

  const liveStroke = useMemo(() => {
    if (freehand.length < 2) return null;
    const d = freehand.map((pt, i) => `${i === 0 ? "M" : "L"} ${vx(pt.x)} ${vy(pt.y)}`).join(" ");
    return <path d={d} fill="none" stroke={color} strokeWidth={3} />;
  }, [freehand, color]);

  const selected = objects.find((object) => object.id === selectedId) ?? null;

  return (
    <div className={cn("space-y-2", className)}>
      {!readOnly ? (
        <div className="flex flex-wrap gap-1">
          {TOOLS.map((t) => (
            <Button
              key={t.id}
              type="button"
              size="sm"
              variant={tool === t.id ? "default" : "outline"}
              onClick={() => {
                setTool(t.id);
                setPendingLine(null);
              }}
            >
              {t.label}
            </Button>
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-8 w-10 cursor-pointer rounded border border-border"
            title="Cor"
          />
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Texto ou nº"
            className="h-8 w-28 rounded border border-border bg-background px-2 text-xs text-foreground"
          />
          {tool === "polygon" && polygon.length > 2 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                addObject({ id: uid(), type: "polygon", points: polygon, color, fill: color, opacity: 0.25 });
                setPolygon([]);
              }}
            >
              Fechar polígono
            </Button>
          ) : null}
          <Button type="button" size="sm" variant="ghost" onClick={undo} disabled={!history.length}>
            Desfazer
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={redo} disabled={!redoStack.length}>
            Refazer
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={removeSelected} disabled={!selectedId}>
            Apagar
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setClearOpen(true)}>
            Limpar
          </Button>
        </div>
      ) : null}
      {selected ? (
        <div className="flex flex-wrap gap-1">
          {"color" in selected ? (
            <input type="color" value={selected.color} onChange={(event) => commit({ ...value, objects: objects.map((item) => item.id === selected.id && "color" in item ? { ...item, color: event.target.value } : item) })} />
          ) : null}
          {"opacity" in selected ? (
            <input type="number" min={0} max={1} step={0.1} value={selected.opacity ?? 1} onChange={(event) => commit({ ...value, objects: objects.map((item) => item.id === selected.id && "opacity" in item ? { ...item, opacity: Number(event.target.value) } : item) })} className="h-8 w-16 rounded bg-background px-1 text-foreground" />
          ) : null}
          {"strokeWidth" in selected ? (
            <input type="number" min={1} max={12} value={selected.strokeWidth ?? 3} onChange={(event) => commit({ ...value, objects: objects.map((item) => item.id === selected.id && "strokeWidth" in item ? { ...item, strokeWidth: Number(event.target.value) } : item) })} className="h-8 w-16 rounded bg-background px-1 text-foreground" />
          ) : null}
          {"fill" in selected ? (
            <input type="color" value={selected.fill || "#000000"} onChange={(event) => commit({ ...value, objects: objects.map((item) => item.id === selected.id && "fill" in item ? { ...item, fill: event.target.value } : item) })} />
          ) : null}
          {selected.type === "text" ? (
            <input value={selected.text} onChange={(event) => commit({ ...value, objects: objects.map((item) => item.id === selected.id && item.type === "text" ? { ...item, text: event.target.value } : item) })} className="h-8 rounded bg-background px-2 text-foreground" />
          ) : null}
          {selected.type === "text" ? (
            <input type="number" min={1} max={12} value={selected.fontSize ?? 3} onChange={(event) => commit({ ...value, objects: objects.map((item) => item.id === selected.id && item.type === "text" ? { ...item, fontSize: Number(event.target.value) } : item) })} className="h-8 w-16 rounded bg-background px-1 text-foreground" />
          ) : null}
        </div>
      ) : null}
      <svg
        ref={svgRef}
        viewBox="0 0 100 68"
        preserveAspectRatio="xMidYMid meet"
        className="aspect-[100/68] h-auto w-full touch-none rounded-md border border-emerald-900/60 bg-emerald-950/50"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <defs>
          <marker id="arrow" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">
            <path d="M0,0 L4,2 L0,4 Z" fill={color} />
          </marker>
        </defs>
        <rect x="8" y="6" width="84" height="56" fill="none" stroke="#ffffff33" />
        <line x1="50" y1="6" x2="50" y2="62" stroke="#ffffff22" />
        {objects.map(renderObject)}
        {objects.filter((object) => object.id === selectedId).map((object) => {
          const dots: Array<{ handle: string; x: number; y: number }> = [];
          if (object.type === "line" || object.type === "arrow" || object.type === "dashedLine" || object.type === "curvedArrow" || object.type === "dashedArrow") {
            dots.push({ handle: "start", x: object.x1, y: object.y1 }, { handle: "end", x: object.x2, y: object.y2 });
            if (object.type === "curvedArrow") dots.push({ handle: "control", x: object.cx ?? (object.x1 + object.x2) / 2, y: object.cy ?? (object.y1 + object.y2) / 2 });
          } else if (object.type === "polygon" || object.type === "freehand") {
            object.points.forEach((point, index) => dots.push({ handle: `v${index}`, x: point.x, y: point.y }));
          } else if (object.type === "rect" || object.type === "zone") {
            dots.push({ handle: "corner", x: object.x + object.w, y: object.y + object.h });
          } else if (object.type === "circle" || object.type === "ellipse") {
            dots.push({ handle: "radius", x: object.cx + object.rx, y: object.cy });
          } else if (object.type === "text") {
            dots.push({ handle: "size", x: object.x + 0.04, y: object.y });
          } else if ("x" in object && "y" in object) {
            dots.push({ handle: "move", x: object.x, y: object.y });
          }
          return dots.map((dot) => (
            <circle
              key={`${object.id}-${dot.handle}`}
              cx={vx(dot.x)}
              cy={vy(dot.y)}
              r={1.4}
              fill="#fff"
              onPointerDown={(event) => {
                event.stopPropagation();
                setHandleDrag({ id: object.id, handle: dot.handle });
              }}
            />
          ));
        })}
        {liveStroke}
      </svg>
      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Limpar desenho?</AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                commit(emptyTacticalDocument());
                setClearOpen(false);
              }}
            >
              Limpar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
