import { DIFFICULTY_LABELS, type Difficulty } from '../ai/skirmish';
import {
  CAMPAIGN_MISSIONS,
  getCampaignMission,
  nextCampaignMission,
  type CampaignMissionDef,
  type CampaignMissionId,
} from '../data/campaign';
import { FACTIONS, type FactionId } from '../data/factions';
import { loadCampaignProgress, nextRecommendedMissionId, type CampaignProgress } from '../save';

export interface CampaignResultView {
  readonly missionId: CampaignMissionId;
  readonly won: boolean;
  readonly bonusAchieved: boolean;
  readonly punchline: string;
}

export interface CampaignUiDeps {
  readonly difficulty: () => Difficulty;
  readonly nickname: () => string;
  readonly launchMission: (missionId: CampaignMissionId, difficulty: Difficulty, nickname: string) => void;
  readonly returnToMenu: () => void;
}

export interface CampaignUiHandle {
  open(): void;
  close(): void;
  refresh(): void;
  showResult(result: CampaignResultView): void;
  hideResult(): void;
}

function el<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

function factionColor(faction: FactionId): string {
  return `#${FACTIONS[faction].color.toString(16).padStart(6, '0')}`;
}

function countProgress(progress: CampaignProgress): { completed: number; stars: number } {
  let completed = 0;
  let stars = 0;
  for (const mission of CAMPAIGN_MISSIONS) {
    const entry = progress.missions[mission.id];
    if (entry?.completed) completed++;
    if (entry?.bonusStar) stars++;
  }
  return { completed, stars };
}

/**
 * Menu Campaign Drawer (`#campaign-panel`) and Mission Result Overlay (`#campaign-result`) controller.
 * All 7 missions are immediately unlocked and replayable; progress badges update from `unirea.campaign.v1`.
 */
export function initCampaign(deps: CampaignUiDeps): CampaignUiHandle {
  const box = el<HTMLDivElement>('menu-box');
  const openBtn = el<HTMLButtonElement>('btn-campaign-open');
  const openBadge = el<HTMLSpanElement>('campaign-open-badge');
  const panel = el<HTMLDivElement>('campaign-panel');
  const progressSummary = el<HTMLSpanElement>('campaign-progress-summary');
  const continueBtn = el<HTMLButtonElement>('btn-campaign-continue');
  const listEl = el<HTMLDivElement>('campaign-list');
  const briefingTitle = el<HTMLHeadingElement>('campaign-briefing-title');
  const briefingMeta = el<HTMLParagraphElement>('campaign-briefing-meta');
  const briefingStory = el<HTMLParagraphElement>('campaign-briefing-story');
  const briefingObjectives = el<HTMLUListElement>('campaign-briefing-objectives');
  const briefingBonus = el<HTMLParagraphElement>('campaign-briefing-bonus');
  const startBtn = el<HTMLButtonElement>('btn-campaign-start');
  const backBtn = el<HTMLButtonElement>('btn-campaign-back');
  const mpPanel = document.getElementById('mp-panel');

  const resultOverlay = el<HTMLDivElement>('campaign-result');
  const resultStatus = el<HTMLDivElement>('campaign-result-status');
  const resultTitle = el<HTMLHeadingElement>('campaign-result-title');
  const resultBadges = el<HTMLDivElement>('campaign-result-badges');
  const resultPunchline = el<HTMLParagraphElement>('campaign-result-punchline');
  const resultNextBtn = el<HTMLButtonElement>('btn-result-next');
  const resultRetryBtn = el<HTMLButtonElement>('btn-result-retry');
  const resultMenuBtn = el<HTMLButtonElement>('btn-result-menu');

  let progress: CampaignProgress = loadCampaignProgress();
  let selectedId: CampaignMissionId = nextRecommendedMissionId(progress);
  let activeResultMissionId: CampaignMissionId | null = null;
  let cardNodes: HTMLButtonElement[] = [];

  function renderSummary(): void {
    const { completed, stars } = countProgress(progress);
    const summaryText = `${completed}/${CAMPAIGN_MISSIONS.length} ✓ · ${stars}/${CAMPAIGN_MISSIONS.length} ★`;
    openBadge.textContent = summaryText;
    progressSummary.textContent = summaryText;

    const recId = nextRecommendedMissionId(progress);
    const rec = getCampaignMission(recId) ?? CAMPAIGN_MISSIONS[0]!;
    continueBtn.textContent = `Continuă campania (M${rec.number})`;
  }

  function buildMissionCard(mission: CampaignMissionDef): HTMLButtonElement {
    const entry = progress.missions[mission.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'campaign-card';
    card.dataset.mission = mission.id;
    card.style.setProperty('--faction', factionColor(mission.player));
    const isSelected = mission.id === selectedId;
    card.classList.toggle('selected', isSelected);
    card.setAttribute('role', 'option');
    card.setAttribute('aria-selected', String(isSelected));

    const top = document.createElement('div');
    top.className = 'campaign-card-top';

    const num = document.createElement('span');
    num.className = 'campaign-card-num';
    num.textContent = `M${mission.number}`;

    const pills = document.createElement('span');
    pills.className = 'campaign-card-pills';

    const donePill = document.createElement('span');
    donePill.className = 'campaign-pill';
    if (entry?.completed) donePill.classList.add('earned');
    donePill.textContent = '✓';
    donePill.title = entry?.completed ? 'Misiune finalizată' : 'Nefinalizată';

    const starPill = document.createElement('span');
    starPill.className = 'campaign-pill star';
    if (entry?.bonusStar) starPill.classList.add('earned');
    starPill.textContent = entry?.bonusStar ? '★' : '☆';
    starPill.title = entry?.bonusStar ? 'Stea bonus câștigată' : 'Stea bonus neîndeplinită';

    pills.append(donePill, starPill);
    top.append(num, pills);

    const title = document.createElement('div');
    title.className = 'campaign-card-title';
    title.textContent = mission.title;

    const meta = document.createElement('div');
    meta.className = 'campaign-card-meta';
    meta.textContent = `${FACTIONS[mission.player].name} · ${mission.eraLabel}`;

    card.append(top, title, meta);
    card.addEventListener('click', () => {
      selectedId = mission.id;
      syncCardSelection();
      renderBriefing();
    });
    return card;
  }

  function syncCardSelection(): void {
    for (const card of cardNodes) {
      const isSelected = card.dataset.mission === selectedId;
      card.classList.toggle('selected', isSelected);
      card.setAttribute('aria-selected', String(isSelected));
    }
  }

  function renderList(): void {
    cardNodes = CAMPAIGN_MISSIONS.map((m) => buildMissionCard(m));
    listEl.replaceChildren(...cardNodes);
  }

  function renderBriefing(): void {
    const mission = getCampaignMission(selectedId) ?? CAMPAIGN_MISSIONS[0]!;
    const entry = progress.missions[mission.id];

    briefingTitle.textContent = `M${mission.number} · ${mission.title}`;

    const metaParts = [FACTIONS[mission.player].name, mission.eraLabel];
    if (entry?.completed) {
      const diffPart = entry.bestDifficulty ? ` (${DIFFICULTY_LABELS[entry.bestDifficulty]})` : '';
      metaParts.push(`✓ Finalizată${diffPart}`);
    }
    if (entry?.bonusStar) {
      metaParts.push('★ Stea bonus');
    }
    briefingMeta.textContent = metaParts.join(' · ');
    briefingStory.textContent = mission.briefing;

    briefingObjectives.replaceChildren(
      ...mission.primaryObjectives.map((obj) => {
        const li = document.createElement('li');
        li.textContent = obj.label;
        return li;
      }),
    );

    briefingBonus.textContent = `${entry?.bonusStar ? '★' : '☆'} Bonus: ${mission.bonusObjective.label}`;
    briefingBonus.classList.toggle('earned', Boolean(entry?.bonusStar));
  }

  function refresh(): void {
    progress = loadCampaignProgress();
    if (!getCampaignMission(selectedId)) {
      selectedId = nextRecommendedMissionId(progress);
    }
    renderSummary();
    renderList();
    renderBriefing();
  }

  function open(): void {
    hideResult();
    progress = loadCampaignProgress();
    selectedId = nextRecommendedMissionId(progress);
    box.classList.remove('mp-mode', 'mp-guest');
    mpPanel?.classList.add('hidden');
    box.classList.add('campaign-mode');
    panel.classList.remove('hidden');
    renderSummary();
    renderList();
    renderBriefing();
  }

  function close(): void {
    box.classList.remove('campaign-mode');
    panel.classList.add('hidden');
  }

  function showResult(result: CampaignResultView): void {
    const mission = getCampaignMission(result.missionId);
    activeResultMissionId = result.missionId;

    resultOverlay.dataset.won = String(result.won);
    resultStatus.textContent = result.won ? 'Victorie! ✓' : 'Înfrângere!';
    resultTitle.textContent = mission ? `M${mission.number} · ${mission.title}` : result.missionId;

    const primaryPill = document.createElement('div');
    primaryPill.className = 'campaign-result-pill';
    if (result.won) primaryPill.classList.add('earned');
    primaryPill.textContent = `Obiectiv principal: ${result.won ? '✓' : '✗'}`;

    const bonusPill = document.createElement('div');
    bonusPill.className = 'campaign-result-pill bonus';
    if (result.bonusAchieved) bonusPill.classList.add('earned');
    const bonusSuffix = mission ? ` · ${mission.bonusObjective.label}` : '';
    bonusPill.textContent = `Stea bonus: ${result.bonusAchieved ? '★' : '☆'}${bonusSuffix}`;

    resultBadges.replaceChildren(primaryPill, bonusPill);
    resultPunchline.textContent = result.punchline;

    const next = result.won ? nextCampaignMission(result.missionId) : null;
    resultNextBtn.classList.toggle('hidden', next === null);

    resultOverlay.classList.remove('hidden');
    refresh();
  }

  function hideResult(): void {
    resultOverlay.classList.add('hidden');
    activeResultMissionId = null;
  }

  openBtn.addEventListener('click', open);
  backBtn.addEventListener('click', close);

  continueBtn.addEventListener('click', () => {
    progress = loadCampaignProgress();
    const recId = nextRecommendedMissionId(progress);
    close();
    deps.launchMission(recId, deps.difficulty(), deps.nickname());
  });

  startBtn.addEventListener('click', () => {
    close();
    deps.launchMission(selectedId, deps.difficulty(), deps.nickname());
  });

  resultNextBtn.addEventListener('click', () => {
    if (!activeResultMissionId) return;
    const next = nextCampaignMission(activeResultMissionId);
    if (!next) return;
    hideResult();
    deps.launchMission(next.id, deps.difficulty(), deps.nickname());
  });

  resultRetryBtn.addEventListener('click', () => {
    if (!activeResultMissionId) return;
    const id = activeResultMissionId;
    hideResult();
    deps.launchMission(id, deps.difficulty(), deps.nickname());
  });

  resultMenuBtn.addEventListener('click', () => {
    hideResult();
    refresh();
    deps.returnToMenu();
  });

  refresh();

  return { open, close, refresh, showResult, hideResult };
}
