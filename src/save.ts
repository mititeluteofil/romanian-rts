import { DIFFICULTY_LABELS, type AiSnapshot, type Difficulty } from './ai/skirmish';
import { CAMPAIGN_MISSIONS, getCampaignMission, type CampaignMissionId } from './data/campaign';
import { ERAS } from './data/eras';
import { FACTIONS, PLAYABLE_FACTION_IDS, type FactionId } from './data/factions';
import type { CameraRotation } from './render/elevation';
import type { CampaignSnapshot } from './sim/campaign';
import { TICK_RATE, type WorldSnapshot } from './sim/world';

export const SAVE_KEY = 'unirea.save.v1';
export const NICKNAME_KEY = 'unirea.nickname.v1';
export const CAMPAIGN_PROGRESS_KEY = 'unirea.campaign.v1';
export const DEFAULT_NICKNAME = 'Voievod';

export interface MissionProgressEntry {
  readonly completed: boolean;
  readonly bonusStar: boolean;
  readonly bestDifficulty?: Difficulty;
}

export interface CampaignProgress {
  readonly version: 1;
  readonly lastPlayedId?: CampaignMissionId;
  readonly missions: Readonly<Partial<Record<CampaignMissionId, MissionProgressEntry>>>;
}

export interface SaveGame {
  readonly version: 1;
  readonly savedAt: number;
  readonly player: FactionId;
  readonly nickname?: string;
  readonly peaceful: boolean;
  readonly difficulty?: Difficulty;
  readonly goalReached: boolean;
  readonly lost: boolean;
  readonly taxed: boolean;
  readonly camera: {
    readonly x: number;
    readonly y: number;
    readonly zoom: number;
    readonly rotation?: CameraRotation;
  };
  readonly world: WorldSnapshot;
  readonly ais: readonly AiSnapshot[];
  readonly campaign?: CampaignSnapshot;
}

const DIFFICULTY_RANK: Readonly<Record<Difficulty, number>> = {
  usor: 1,
  normal: 2,
  greu: 3,
};

function isDifficulty(value: unknown): value is Difficulty {
  return value === 'usor' || value === 'normal' || value === 'greu';
}

function isCampaignMissionId(value: unknown): value is CampaignMissionId {
  return typeof value === 'string' && getCampaignMission(value) !== undefined;
}

function higherDifficulty(a: Difficulty | undefined, b: Difficulty): Difficulty {
  if (!a) return b;
  return DIFFICULTY_RANK[b] > DIFFICULTY_RANK[a] ? b : a;
}

/** Load persistent single-player campaign meta-progression safely (SSR & corrupt-JSON resilient). */
export function loadCampaignProgress(): CampaignProgress {
  const empty: CampaignProgress = { version: 1, missions: {} };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(CAMPAIGN_PROGRESS_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<CampaignProgress> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) return empty;

    const missions: Partial<Record<CampaignMissionId, MissionProgressEntry>> = {};
    const rawMissions = parsed.missions;
    if (rawMissions && typeof rawMissions === 'object') {
      for (const def of CAMPAIGN_MISSIONS) {
        const entry = (rawMissions as Record<string, unknown>)[def.id];
        if (!entry || typeof entry !== 'object') continue;
        const rec = entry as Partial<MissionProgressEntry>;
        if (typeof rec.completed !== 'boolean' || typeof rec.bonusStar !== 'boolean') continue;
        missions[def.id] = {
          completed: rec.completed,
          bonusStar: rec.bonusStar,
          ...(isDifficulty(rec.bestDifficulty) ? { bestDifficulty: rec.bestDifficulty } : {}),
        };
      }
    }

    return {
      version: 1,
      ...(isCampaignMissionId(parsed.lastPlayedId) ? { lastPlayedId: parsed.lastPlayedId } : {}),
      missions,
    };
  } catch {
    return empty;
  }
}

/**
 * Record a mission outcome monotonically:
 * - Always updates `lastPlayedId`.
 * - On victory, sets `completed = true`, latches `bonusStar` (`prev || bonusStar`), and keeps the highest difficulty.
 * - On defeat, leaves any prior victory/star/difficulty untouched.
 */
export function recordMissionResult(
  missionId: CampaignMissionId,
  difficulty: Difficulty,
  won: boolean,
  bonusStar: boolean,
): CampaignProgress {
  const current = loadCampaignProgress();
  const prev = current.missions[missionId];
  const nextMissions: Partial<Record<CampaignMissionId, MissionProgressEntry>> = { ...current.missions };

  if (won) {
    nextMissions[missionId] = {
      completed: true,
      bonusStar: Boolean(prev?.bonusStar || bonusStar),
      bestDifficulty: higherDifficulty(prev?.bestDifficulty, difficulty),
    };
  }

  const next: CampaignProgress = {
    version: 1,
    lastPlayedId: missionId,
    missions: nextMissions,
  };

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CAMPAIGN_PROGRESS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

/** Return the first incomplete mission in `1..7` order, wrapping to `'m1_dobrogea'` once all 7 are done. */
export function nextRecommendedMissionId(progress: CampaignProgress): CampaignMissionId {
  for (const mission of CAMPAIGN_MISSIONS) {
    if (!progress.missions[mission.id]?.completed) return mission.id;
  }
  return 'm1_dobrogea';
}

/** Clean up a user-entered nickname, falling back to DEFAULT_NICKNAME ("Voievod") when empty. */
export function sanitizeNickname(raw?: string | null): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 24);
  return cleaned.length > 0 ? cleaned : DEFAULT_NICKNAME;
}

export function loadNickname(): string {
  if (typeof window === 'undefined') return DEFAULT_NICKNAME;
  try {
    return sanitizeNickname(window.localStorage.getItem(NICKNAME_KEY));
  } catch {
    return DEFAULT_NICKNAME;
  }
}

export function saveNickname(raw?: string | null): string {
  const nick = sanitizeNickname(raw);
  if (typeof window !== 'undefined') {
    try {
      if ((raw ?? '').trim().length === 0) window.localStorage.removeItem(NICKNAME_KEY);
      else window.localStorage.setItem(NICKNAME_KEY, nick);
    } catch {
      // ignore storage errors
    }
  }
  return nick;
}

export function saveGame(save: SaveGame): boolean {
  if (typeof window === 'undefined') return false;
  try {
    window.localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

export function loadGame(): SaveGame | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SaveGame>;
    if (
      parsed.version !== 1 ||
      !PLAYABLE_FACTION_IDS.includes(parsed.player as FactionId) ||
      !parsed.world ||
      parsed.world.version !== 1 ||
      !Array.isArray(parsed.ais) ||
      !parsed.camera
    ) {
      return null;
    }
    if (parsed.campaign !== undefined) {
      const c = parsed.campaign as Partial<CampaignSnapshot> | null;
      if (
        !c ||
        typeof c !== 'object' ||
        c.version !== 1 ||
        typeof c.missionId !== 'string' ||
        !getCampaignMission(c.missionId) ||
        !isDifficulty(c.difficulty) ||
        typeof c.outcome !== 'string' ||
        (c.outcome !== 'playing' && c.outcome !== 'won' && c.outcome !== 'lost') ||
        !Array.isArray(c.spawnedWaves) ||
        !c.waveUnitIds ||
        typeof c.waveUnitIds !== 'object' ||
        Array.isArray(c.waveUnitIds) ||
        !Object.values(c.waveUnitIds).every(Array.isArray) ||
        !Array.isArray(c.firedBeats) ||
        !Array.isArray(c.announcedObjectives) ||
        !c.trackedUnitIds ||
        typeof c.trackedUnitIds !== 'object' ||
        Array.isArray(c.trackedUnitIds)
      ) {
        return null;
      }
    }
    return parsed as SaveGame;
  } catch {
    return null;
  }
}

export function clearSave(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function formatSaveSummary(save: SaveGame): string {
  const nick = sanitizeNickname(save.nickname);
  const faction = FACTIONS[save.player].name;
  const era = ERAS[save.world.era[save.player]] ?? ERAS[0]!;
  const mins = Math.floor(save.world.tick / TICK_RATE / 60);
  const secs = Math.floor(save.world.tick / TICK_RATE) % 60;
  const time = mins > 0 ? `${mins}m ${secs.toString().padStart(2, '0')}s` : `${secs}s`;
  const mission = save.campaign ? getCampaignMission(save.campaign.missionId) : undefined;
  if (mission) {
    const diff = DIFFICULTY_LABELS[save.campaign?.difficulty ?? save.difficulty ?? 'normal'];
    return `Campanie M${mission.number} · ${mission.title} · ${faction} · ${era.name} (${era.year}) · ${diff} · ${time}`;
  }
  const mode = save.peaceful ? ' · Fără război' : ` · ${DIFFICULTY_LABELS[save.difficulty ?? 'normal']}`;
  return `${nick} · ${faction} · ${era.name} (${era.year})${mode} · ${time}`;
}
