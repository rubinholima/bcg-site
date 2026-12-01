import { displayedVideoRect } from "./analysis-studio-completion";
import {
  DEFAULT_STUDIO_LAYOUT,
  clampStudioLayout,
  dragStudioDivider,
  parseStudioLayout,
  workspaceGridColumns,
} from "./analysis-studio-layout";
import {
  TACTICAL_VIEWBOX,
  clientToDisplayedVideoNorm,
  clientToSvgNorm,
  cssLocalToBacking,
  displayedNormToClient,
  normToSvgUser,
  redoDocument,
  svgUserToNorm,
  undoDocument,
  vx,
  vy,
} from "./analysis-studio-pointer";

const view = { width: 1440, height: 900 };

describe("Analysis Studio — layout", () => {
  it("abre em 25/50/25 com painéis independentes", () => {
    expect(DEFAULT_STUDIO_LAYOUT.leftRatio).toBe(0.25);
    expect(DEFAULT_STUDIO_LAYOUT.rightRatio).toBe(0.25);
    const columns = workspaceGridColumns(DEFAULT_STUDIO_LAYOUT);
    expect(columns).toContain("0.25fr");
    expect(columns).toContain("0.5fr");
    expect(columns.split("8px")).toHaveLength(3);
    expect(columns).not.toContain("440px");
  });

  it("a aba de vídeo ocupa a faixa inteira e a faixa estreita empilha", () => {
    expect(workspaceGridColumns({ ...DEFAULT_STUDIO_LAYOUT, maximized: "video" })).toBe("minmax(0,1fr)");
    expect(workspaceGridColumns(DEFAULT_STUDIO_LAYOUT, true)).toBe("minmax(0,1fr)");
  });

  it("recusa proporção inválida e não deixa painel negativo ou cobrindo o vídeo", () => {
    const broken = clampStudioLayout(
      { ...DEFAULT_STUDIO_LAYOUT, leftRatio: -4, rightRatio: 9, timelineHeight: Number.NaN },
      view,
    );
    expect(broken.leftRatio).toBeGreaterThanOrEqual(0.16);
    expect(broken.rightRatio).toBeGreaterThanOrEqual(0.16);
    expect(broken.leftRatio + broken.rightRatio).toBeLessThanOrEqual(0.68);
    expect(broken.timelineHeight).toBeGreaterThan(0);
    const dragged = dragStudioDivider(DEFAULT_STUDIO_LAYOUT, "left", -5000, view);
    expect(dragged.leftRatio).toBeGreaterThanOrEqual(0.16);
    expect(dragged.leftRatio).toBeLessThanOrEqual(0.4);
  });

  it("JSON inválido cai no padrão sem apagar o texto original", () => {
    const raw = "{leftWidth:440";
    const layout = parseStudioLayout(raw);
    expect(layout.leftRatio).toBe(0.25);
    expect(layout.rightRatio).toBe(0.25);
    expect(raw).toBe("{leftWidth:440");
  });

  it("layout antigo em pixels não volta a largura quebrada", () => {
    const raw = JSON.stringify({ leftWidth: 440, rightWidth: 280, mode: "compact" });
    const layout = parseStudioLayout(raw);
    expect(layout.leftRatio).toBe(0.25);
    expect(layout.rightRatio).toBe(0.25);
    expect(workspaceGridColumns(layout)).not.toContain("440px");
    expect(raw).toContain("440");
  });

  it("layout padrão restaura a proporção aprovada", () => {
    const custom = dragStudioDivider(DEFAULT_STUDIO_LAYOUT, "right", -200, view);
    const restored = parseStudioLayout(JSON.stringify(DEFAULT_STUDIO_LAYOUT));
    expect(restored.leftRatio).toBe(DEFAULT_STUDIO_LAYOUT.leftRatio);
    expect(restored.rightRatio).toBe(DEFAULT_STUDIO_LAYOUT.rightRatio);
    expect(custom.rightRatio).not.toBe(restored.rightRatio);
  });
});

describe("Analysis Studio — coordenadas", () => {
  it("mapeia o centro do viewBox para y 34, não 50", () => {
    const user = normToSvgUser({ x: 0.5, y: 0.5 });
    expect(user).toEqual({ x: 50, y: 34 });
    expect(vy(0.5)).toBe(34);
    expect(vx(0.5)).toBe(50);
    expect(svgUserToNorm(user)).toEqual({ x: 0.5, y: 0.5 });
  });

  it("converte ponteiro com deslocamento, scroll e área útil", () => {
    const rect = { left: 320, top: -40, width: 200, height: 200 };
    const center = clientToSvgNorm({ clientX: 420, clientY: 60, rect });
    expect(center).toEqual({ x: 0.5, y: 0.5 });
    expect(clientToSvgNorm({ clientX: 330, clientY: -30, rect })).toBeNull();
  });

  it("fecha o ciclo em até 1px nas dimensões nativas e escaladas", () => {
    const rect = { left: 80, top: 140, width: 500, height: 340 };
    const content = displayedVideoRect(rect, TACTICAL_VIEWBOX);
    const client = { x: rect.left + content.x + 12.4, y: rect.top + content.y + 40.2 };
    const norm = clientToSvgNorm({ clientX: client.x, clientY: client.y, rect });
    expect(norm).not.toBeNull();
    const user = normToSvgUser(norm!);
    const back = svgUserToNorm(user);
    const cssX = rect.left + content.x + back.x * content.width;
    const cssY = rect.top + content.y + back.y * content.height;
    expect(Math.abs(cssX - client.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(cssY - client.y)).toBeLessThanOrEqual(1);
  });

  it("não aplica devicePixelRatio duas vezes", () => {
    const backing = cssLocalToBacking({ x: 10, y: 20 }, { width: 100, height: 50 }, { width: 200, height: 100 });
    expect(backing).toEqual({ x: 20, y: 40 });
    const doubled = cssLocalToBacking(backing, { width: 100, height: 50 }, { width: 200, height: 100 });
    expect(doubled).not.toEqual(backing);
  });

  it("letterbox de vídeo ignora clique fora da imagem e mantém a fração depois do resize", () => {
    const rect = { left: 10, top: 20, width: 320, height: 240 };
    const source = { width: 1920, height: 1080 };
    const outside = clientToDisplayedVideoNorm({ clientX: 12, clientY: 22, rect, source });
    expect(outside).toBeNull();
    const content = displayedVideoRect(rect, source);
    const inside = clientToDisplayedVideoNorm({
      clientX: rect.left + content.x + content.width / 2,
      clientY: rect.top + content.y + content.height / 2,
      rect,
      source,
    });
    expect(inside).toEqual({ x: 0.5, y: 0.5 });
    const resized = { left: 0, top: 0, width: 1600, height: 400 };
    const again = displayedNormToClient(inside!, resized, source);
    const round = clientToDisplayedVideoNorm({ clientX: again.x, clientY: again.y, rect: resized, source });
    expect(round).toEqual({ x: 0.5, y: 0.5 });
  });

  it("não reinterpreta anotação histórica 0–1", () => {
    const stored = { x: 0.25, y: 0.75 };
    const user = normToSvgUser(stored);
    expect(svgUserToNorm(user)).toEqual(stored);
    expect(user.y).toBe(51);
    expect(user.y).not.toBe(75);
  });
});

describe("Analysis Studio — desenho", () => {
  const empty = { objects: [] as Array<Record<string, unknown>> };

  it("posiciona bola, jogador, linha, seta, mão livre e forma no ponto do ponteiro", () => {
    const ball = normToSvgUser({ x: 0.2, y: 0.4 });
    const player = normToSvgUser({ x: 0.8, y: 0.1 });
    const line = { start: normToSvgUser({ x: 0.1, y: 0.2 }), end: normToSvgUser({ x: 0.9, y: 0.7 }) };
    const freehand = [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.3 }].map((point) => normToSvgUser(point));
    const shape = { x: vx(0.3), y: vy(0.3), w: vx(0.2), h: vy(0.1) };
    expect(ball.x).toBeCloseTo(20);
    expect(ball.y).toBeCloseTo(27.2);
    expect(player.x).toBe(80);
    expect(line.start.x).toBeCloseTo(10);
    expect(line.start.y).toBeCloseTo(13.6);
    expect(line.end.x).toBeCloseTo(90);
    expect(line.end.y).toBeCloseTo(47.6);
    expect(freehand[1].x).toBeCloseTo(20);
    expect(freehand[1].y).toBeCloseTo(20.4);
    expect(shape.h).toBeCloseTo(6.8);
  });

  it("desfaz e refaz sem perder o documento", () => {
    const withBall = { objects: [{ type: "ball", x: 0.5, y: 0.5 }] };
    const undone = undoDocument([empty], withBall, []);
    expect(undone?.current).toEqual(empty);
    expect(undone?.redo).toEqual([withBall]);
    const redone = redoDocument(undone!.history, undone!.current, undone!.redo);
    expect(redone?.current).toEqual(withBall);
  });
});
