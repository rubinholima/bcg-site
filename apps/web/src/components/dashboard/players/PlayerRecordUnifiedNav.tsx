"use client";

import { useMemo } from "react";
import type { PlayerTabConfig } from "@/lib/dashboard-menu.config";
import {
  buildPlayerTabGroups,
  type PlayerTabGroupNav,
} from "@/lib/player-record-nav.config";
import { PLAYER_REG_SECTIONS } from "@/lib/player-registration-nav";
import { NativeSelect, nativeSelectClassName } from "@/components/ui/native-select";
import { PlayerDossierTrigger } from "@/components/dashboard/players/PlayerDossierDialog";
import { cn } from "@/lib/utils";

export type PlayerRecordNavValue = string;

function encodeNav(tabId: string, regSection?: string): PlayerRecordNavValue {
  if (tabId === "dados" && regSection) return `dados:${regSection}`;
  return tabId;
}

export function parsePlayerRecordNavValue(value: PlayerRecordNavValue): {
  tabId: string;
  regSection?: string;
} {
  if (value.startsWith("dados:")) {
    const reg = value.slice("dados:".length);
    return { tabId: "dados", regSection: reg || "identificacao" };
  }
  return { tabId: value };
}

function buildOptions(groups: PlayerTabGroupNav[]) {
  const items: Array<{ value: string; label: string; group: string }> = [];
  for (const group of groups) {
    for (const tab of group.tabs) {
      if (tab.id === "dados") {
        for (const reg of PLAYER_REG_SECTIONS) {
          items.push({
            value: encodeNav("dados", reg.id),
            label: `${group.label} › ${tab.label} › ${reg.label}`,
            group: group.label,
          });
        }
      } else {
        items.push({
          value: tab.id,
          label: `${group.label} › ${tab.label}`,
          group: group.label,
        });
      }
    }
  }
  return items;
}

type Props = {
  tabs: PlayerTabConfig[];
  activeTab: string;
  activeRegSection: string;
  onNavigate: (tabId: string, regSection?: string) => void;
  canAccessTab: (tab: PlayerTabConfig) => boolean;
  dossierPlayerId?: string;
  dossierPlayerName?: string;
  compact?: boolean;
  className?: string;
};

export function PlayerRecordUnifiedNav({
  tabs,
  activeTab,
  activeRegSection,
  onNavigate,
  canAccessTab,
  dossierPlayerId,
  dossierPlayerName,
  compact = false,
  className,
}: Props) {
  const groups = useMemo(() => buildPlayerTabGroups(tabs, canAccessTab), [tabs, canAccessTab]);
  const options = useMemo(() => buildOptions(groups), [groups]);

  const currentValue =
    activeTab === "dados" ? encodeNav("dados", activeRegSection) : activeTab;

  const groupedLabels = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (const o of options) {
      if (!seen.has(o.group)) {
        seen.add(o.group);
        out.push(o.group);
      }
    }
    return out;
  }, [options]);

  return (
    <div className={cn("flex flex-col gap-2 sm:flex-row sm:items-stretch sm:gap-2", className)}>
      <div className="min-w-0 flex-1">
        <NativeSelect
          value={options.some((o) => o.value === currentValue) ? currentValue : options[0]?.value ?? ""}
          onChange={(e) => {
            const { tabId, regSection } = parsePlayerRecordNavValue(e.target.value);
            onNavigate(tabId, regSection);
          }}
          aria-label="Seção da ficha do atleta"
          className={cn(
            nativeSelectClassName(),
            "w-full min-h-[44px] font-medium text-foreground",
            compact && "min-h-[40px] text-sm",
          )}
        >
          {groupedLabels.map((groupLabel) => (
            <optgroup key={groupLabel} label={groupLabel}>
              {options
                .filter((o) => o.group === groupLabel)
                .map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </NativeSelect>
      </div>
      {dossierPlayerId && dossierPlayerName ? (
        <PlayerDossierTrigger
          playerId={dossierPlayerId}
          playerName={dossierPlayerName}
          navStyle
        />
      ) : null}
    </div>
  );
}