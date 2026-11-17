"use client";

import { useMemo } from "react";
import type { PlayerTabConfig } from "@/lib/dashboard-menu.config";
import {
  buildPlayerTabGroups,
  findPlayerTabGroup,
  type PlayerTabGroupNav,
} from "@/lib/player-record-nav.config";
import { PlayerDossierTrigger } from "@/components/dashboard/players/PlayerDossierDialog";
import { playerRecordGroupButtonClass } from "@/lib/player-record-nav.styles";
import { cn } from "@/lib/utils";

type PlayerRecordGroupedNavProps = {
  tabs: PlayerTabConfig[];
  activeTab: string;
  onChange: (tabId: string) => void;
  canAccessTab: (tab: PlayerTabConfig) => boolean;
  /** Ação fixa após o grupo Histórico — ex.: Dossiê do Atleta */
  dossierPlayerId?: string;
  dossierPlayerName?: string;
  /** Abas menores. */
  compact?: boolean;
  /** Barra sticky ao rolar — uma linha bem baixa. */
  ultraCompact?: boolean;
};

function GroupButton({
  group,
  active,
  onClick,
  compact,
  ultraCompact,
}: {
  group: PlayerTabGroupNav;
  active: boolean;
  onClick: () => void;
  compact?: boolean;
  ultraCompact?: boolean;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={playerRecordGroupButtonClass(active, compact, ultraCompact)}
    >
      {group.label}
    </button>
  );
}

function SubsectionButton({
  tab,
  active,
  onClick,
  compact,
  ultraCompact,
}: {
  tab: PlayerTabConfig;
  active: boolean;
  onClick: () => void;
  compact?: boolean;
  ultraCompact?: boolean;
}) {
  const Icon = tab.icon;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-md border transition-colors",
        ultraCompact
          ? "min-h-[30px] px-1.5 py-1 text-[11px]"
          : compact
            ? "min-h-[34px] px-2 py-1.5 text-xs"
            : "min-h-[40px] gap-2 px-3 py-2 text-sm",
        active
          ? "border-violet-500/45 bg-violet-500/12 font-medium text-violet-950 dark:text-violet-100"
          : "border-border/60 bg-muted/30 text-muted-foreground hover:border-violet-500/25 hover:text-foreground dark:bg-zinc-950/30 dark:text-zinc-400 dark:hover:text-zinc-100",
      )}
    >
      <Icon className={cn("shrink-0 opacity-80", compact ? "h-3.5 w-3.5" : "h-4 w-4")} aria-hidden />
      <span className="whitespace-nowrap">{tab.label}</span>
    </button>
  );
}

export function PlayerRecordGroupedNav({
  tabs,
  activeTab,
  onChange,
  canAccessTab,
  dossierPlayerId,
  dossierPlayerName,
  compact = false,
  ultraCompact = false,
}: PlayerRecordGroupedNavProps) {
  const groups = useMemo(
    () => buildPlayerTabGroups(tabs, canAccessTab),
    [tabs, canAccessTab],
  );

  const activeGroup = useMemo(
    () => findPlayerTabGroup(groups, activeTab) ?? groups[0],
    [groups, activeTab],
  );

  const handleGroupClick = (group: PlayerTabGroupNav) => {
    if (group.tabs.some((tab) => tab.id === activeTab)) return;
    const next = group.tabs[0]?.id;
    if (next) onChange(next);
  };

  if (groups.length === 0) return null;

  const showSubsections = (activeGroup?.tabs.length ?? 0) > 1;

  if (ultraCompact && showSubsections && activeGroup) {
    return (
      <nav aria-label="Navegação da ficha do atleta" className="transition-all duration-200">
        <div
          role="tablist"
          aria-label={`Seções — ${activeGroup.label}`}
          className={cn(
            "flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5",
            "[scrollbar-width:thin] [scrollbar-color:rgba(139,92,246,0.35)_transparent]",
          )}
        >
          {activeGroup.tabs.map((tab) => (
            <SubsectionButton
              key={tab.id}
              tab={tab}
              active={activeTab === tab.id}
              onClick={() => onChange(tab.id)}
              compact
              ultraCompact
            />
          ))}
          {dossierPlayerId && dossierPlayerName ? (
            <PlayerDossierTrigger
              playerId={dossierPlayerId}
              playerName={dossierPlayerName}
              navStyle
              ultraCompact
            />
          ) : null}
        </div>
      </nav>
    );
  }

  return (
    <nav
      aria-label="Navegação da ficha do atleta"
      className={cn(
        "transition-all duration-200",
        ultraCompact ? "space-y-1" : compact ? "space-y-2" : "space-y-3",
      )}
    >
      <div
        role="tablist"
        aria-label="Grupos da ficha"
        className={cn(
          "flex gap-2 overflow-x-auto pb-0.5 sm:gap-2.5",
          !compact && !ultraCompact && "gap-2.5",
          "[scrollbar-width:thin] [scrollbar-color:rgba(139,92,246,0.35)_transparent]",
          "[&::-webkit-scrollbar]:h-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-violet-500/35",
        )}
      >
        {groups.map((group) => (
          <GroupButton
            key={group.id}
            group={group}
            active={activeGroup?.id === group.id}
            onClick={() => handleGroupClick(group)}
            compact={compact}
            ultraCompact={ultraCompact}
          />
        ))}
        {dossierPlayerId && dossierPlayerName ? (
          <PlayerDossierTrigger
            playerId={dossierPlayerId}
            playerName={dossierPlayerName}
            navStyle
            ultraCompact={ultraCompact}
          />
        ) : null}
      </div>

      {showSubsections && activeGroup ? (
        <div
          role="tablist"
          aria-label={`Seções — ${activeGroup.label}`}
          className={cn(
            "flex flex-wrap gap-2 sm:gap-2.5",
            "max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:pb-0.5",
            "[scrollbar-width:thin] [scrollbar-color:rgba(139,92,246,0.25)_transparent]",
          )}
        >
          {activeGroup.tabs.map((tab) => (
            <SubsectionButton
              key={tab.id}
              tab={tab}
              active={activeTab === tab.id}
              onClick={() => onChange(tab.id)}
              compact={compact}
              ultraCompact={ultraCompact}
            />
          ))}
        </div>
      ) : activeGroup?.tabs[0] && !ultraCompact ? (
        <p className="text-xs text-muted-foreground">
          {activeGroup.label}
          {" · "}
          <span className="text-foreground/80">{activeGroup.tabs[0].label}</span>
        </p>
      ) : null}
    </nav>
  );
}
