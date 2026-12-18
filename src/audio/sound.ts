import type { FactionId, LineKind, UnitKind } from '../data/factions';

export type SfxKind =
  | 'select'
  | 'order'
  | 'hit'
  | 'die'
  | 'built'
  | 'train'
  | 'distill'
  | 'era'
  | 'bribeOk'
  | 'bribeFail'
  | 'haraci'
  | 'raid'
  | 'palinca'
  | 'taunt'
  | 'rezolvaOk'
  | 'rezolvaFail'
  | 'plaja'
  | 'iures'
  | 'research'
  | 'scandal'
  | 'win'
  | 'lose'
  | 'save'
  | 'chant'
  | 'convert'
  | 'blessing'
  | 'faithCountdown'
  | 'gun'
  | 'cannon'
  | 'misfire'
  | 'metal';

export type VoiceEventKind =
  | LineKind
  | 'built'
  | 'bribe'
  | 'haraciRefuse'
  | 'era'
  | 'win'
  | 'lose'
  | 'heal'
  | 'chant'
  | 'convert'
  | 'blessing'
  | 'faithCountdown'
  | 'quirk';

export interface VoiceLineContext {
  readonly faction: FactionId;
  readonly unitKind?: UnitKind;
  readonly kind: VoiceEventKind;
  readonly text: string;
}

/**
 * External voice-line hook: replace or augment the built-in voice pack / chirp
 * with custom audio clips or SpeechSynthesis.
 */
export type VoiceLineHook = (ctx: VoiceLineContext) => void;

const MUTE_KEY = 'unirea.muted';
const TTS_KEY = 'unirea.tts';

const FACTION_BASE_HZ: Readonly<Record<FactionId, number>> = {
  ardeal: 210,
  moldova: 270,
  tara: 245,
  dobrogea: 255,
  oltenia: 285,
  otomani: 195,
};

/** Pre-cut voice clips under `public/voices/` mapped by faction and line kind. */
const VOICE_CLIPS: Readonly<Partial<Record<FactionId, Readonly<Partial<Record<VoiceEventKind, readonly string[]>>>>>> = {
  moldova: {
    select: [
      'moldova/si-vrei-1.mp3',
      'moldova/si-vrei-2.mp3',
      'moldova/si-vrei-3.mp3',
      'moldova/nu-inteleg.mp3',
      'moldova/de-ce-aici.mp3',
    ],
    build: ['moldova/cocioaba.mp3', 'moldova/cocioaba-gatul.mp3', 'moldova/munca-hai.mp3'],
    built: ['moldova/cocioaba.mp3', 'moldova/victorie.mp3', 'common/biserica.mp3'],
    move: [
      'moldova/veniti.mp3',
      'moldova/munca-hai.mp3',
      'moldova/italia.mp3',
      'moldova/ochielari.mp3',
      'moldova/vint.mp3',
      'moldova/auras-steag.mp3',
      'common/mai-aproape.mp3',
    ],
    wood: ['moldova/munca-hai.mp3', 'moldova/veniti.mp3'],
    plums: ['moldova/munca-hai.mp3', 'moldova/veniti.mp3'],
    attack: [
      'moldova/cap-de-bour.mp3',
      'moldova/metal-stefan.mp3',
      'moldova/metal-au.mp3',
      'moldova/pumni.mp3',
      'moldova/ne-batem.mp3',
      'moldova/sase-saci.mp3',
      'moldova/eminescu.mp3',
      'common/luptam-turcii.mp3',
      'common/chef-ucid.mp3',
    ],
    taunt: [
      'moldova/si-vrei-3.mp3',
      'moldova/si-vrei-2.mp3',
      'moldova/mai-tare.mp3',
      'moldova/sase-saci.mp3',
      'common/pregatiti.mp3',
      'common/vorbeste-frumos.mp3',
    ],
    scandal: [
      'moldova/si-vrei-1.mp3',
      'moldova/mai-tare.mp3',
      'moldova/voltaj.mp3',
      'moldova/mortii-ei.mp3',
      'moldova/cocioaba-gatul.mp3',
      'common/suntem-razna.mp3',
      'common/umbla-random.mp3',
    ],
    drink: ['common/umbla-random.mp3', 'common/suntem-razna.mp3'],
    era: ['common/tara-unita.mp3', 'common/dam-drumul.mp3'],
    die: ['moldova/alergic.mp3', 'moldova/metal-stefan.mp3', 'moldova/mortii-ei.mp3'],
    win: ['moldova/victorie.mp3', 'common/tara-unita.mp3'],
  },
  ardeal: {
    select: ['ardeal/nem-tudom.mp3', 'ardeal/ce-cauti.mp3', 'ardeal/inainte-munca.mp3'],
    taunt: ['ardeal/ce-cauti.mp3', 'common/vorbeste-frumos.mp3', 'common/pregatiti.mp3'],
    scandal: ['ardeal/nem-tudom.mp3', 'ardeal/nu-fac-nimic.mp3', 'common/suntem-razna.mp3'],
    drink: ['ardeal/palinca-hai.mp3', 'common/umbla-random.mp3'],
    build: ['ardeal/palinca-hai.mp3', 'ardeal/maine-cafa.mp3', 'ardeal/inainte-munca.mp3'],
    built: ['common/biserica.mp3', 'common/dam-drumul.mp3'],
    move: ['ardeal/maine-cafa.mp3', 'ardeal/inainte-munca.mp3', 'ardeal/maine-ne-apucam.mp3', 'common/mai-aproape.mp3'],
    wood: ['ardeal/maine-cafa.mp3', 'ardeal/inainte-munca.mp3'],
    plums: ['ardeal/palinca-hai.mp3', 'ardeal/nu-fac-nimic.mp3'],
    attack: ['common/pregatiti.mp3', 'common/luptam-turcii.mp3', 'common/chef-ucid.mp3'],
    era: ['common/tara-unita.mp3', 'common/dam-drumul.mp3'],
    win: ['common/tara-unita.mp3'],
  },
  tara: {
    select: ['tara/da-boss.mp3', 'tara/sa-stie.mp3', 'tara/hai-baiatule.mp3'],
    move: ['tara/da-boss.mp3', 'tara/hai-baiatule.mp3', 'tara/nu-ne-batem.mp3', 'common/mai-aproape.mp3'],
    wood: ['tara/da-boss.mp3', 'tara/hai-producem.mp3', 'tara/auras-munca.mp3'],
    plums: ['tara/auras-munca.mp3', 'tara/hai-producem.mp3', 'tara/da-boss.mp3'],
    build: ['tara/facem-janica.mp3', 'tara/faliment.mp3', 'tara/hai-producem.mp3', 'tara/mall-tarani.mp3'],
    built: ['tara/facem-janica.mp3', 'tara/sa-stie.mp3', 'tara/mall-tarani.mp3', 'common/biserica.mp3'],
    bribe: ['tara/facem-janica.mp3', 'tara/faliment.mp3'],
    attack: [
      'tara/baga-sabia.mp3',
      'tara/sabia-teaca-nsfw.mp3',
      'tara/natia-matii.mp3',
      'tara/sa-stie.mp3',
      'common/puterea-intimidarii.mp3',
      'common/pregatiti.mp3',
      'common/luptam-turcii.mp3',
    ],
    taunt: [
      'tara/baga-sabia.mp3',
      'tara/sabia-teaca-nsfw.mp3',
      'tara/ce-fata-are.mp3',
      'tara/sa-stie.mp3',
      'common/puterea-intimidarii.mp3',
      'common/vorbeste-frumos.mp3',
    ],
    scandal: [
      'tara/ce-fata-are.mp3',
      'tara/natia-matii.mp3',
      'tara/faliment.mp3',
      'tara/nu-ne-batem.mp3',
      'common/suntem-razna.mp3',
      'common/umbla-random.mp3',
    ],
    drink: ['common/umbla-random.mp3', 'common/suntem-razna.mp3'],
    era: ['common/tara-unita.mp3', 'common/dam-drumul.mp3'],
    win: ['common/tara-unita.mp3'],
  },
  oltenia: {
    select: ['oltenia/toata-lumea.mp3', 'tara/hai-baiatule.mp3', 'tara/sa-stie.mp3'],
    move: ['oltenia/patru-ore.mp3', 'common/mai-aproape.mp3', 'tara/hai-baiatule.mp3', 'tara/auras-munca.mp3'],
    wood: ['tara/hai-producem.mp3', 'tara/auras-munca.mp3'],
    plums: ['tara/auras-munca.mp3', 'tara/hai-producem.mp3'],
    build: ['tara/facem-janica.mp3', 'tara/sa-stie.mp3'],
    built: ['tara/sa-stie.mp3', 'tara/facem-janica.mp3', 'common/biserica.mp3'],
    attack: [
      'oltenia/toata-lumea.mp3',
      'tara/baga-sabia.mp3',
      'tara/sabia-teaca-nsfw.mp3',
      'tara/natia-matii.mp3',
      'common/chef-ucid.mp3',
      'common/luptam-turcii.mp3',
    ],
    taunt: ['oltenia/toata-lumea.mp3', 'tara/baga-sabia.mp3', 'tara/ce-fata-are.mp3', 'common/vorbeste-frumos.mp3'],
    scandal: ['tara/ce-fata-are.mp3', 'tara/natia-matii.mp3', 'common/suntem-razna.mp3'],
    drink: ['common/umbla-random.mp3'],
    era: ['common/tara-unita.mp3', 'common/dam-drumul.mp3'],
    win: ['oltenia/toata-lumea.mp3', 'common/tara-unita.mp3'],
  },
  dobrogea: {
    select: ['dobrogea/modul-practice.mp3', 'dobrogea/prinzi-regulile.mp3', 'common/pregatiti.mp3'],
    move: ['common/mai-aproape.mp3', 'dobrogea/prinzi-regulile.mp3'],
    build: ['common/dam-drumul.mp3'],
    built: ['common/biserica.mp3', 'common/dam-drumul.mp3'],
    attack: ['common/pregatiti.mp3', 'common/luptam-turcii.mp3', 'common/chef-ucid.mp3'],
    taunt: ['dobrogea/modul-practice.mp3', 'common/vorbeste-frumos.mp3'],
    scandal: ['common/suntem-razna.mp3', 'common/umbla-random.mp3'],
    drink: ['common/umbla-random.mp3'],
    era: ['common/dam-drumul.mp3', 'common/tara-unita.mp3'],
    win: ['common/tara-unita.mp3'],
  },
};

const PRIEST_CLIPS: Readonly<Partial<Record<VoiceEventKind, string>>> = {
  select: 'priest/select.mp3',
  chant: 'priest/chant.mp3',
  convert: 'priest/convert.mp3',
  heal: 'priest/heal.mp3',
  blessing: 'priest/blessing.mp3',
  die: 'priest/die.mp3',
};

function pickDistinct(options: readonly string[], avoidClip?: string, roll = Math.random): string | undefined {
  if (options.length === 0) return undefined;
  const filtered = avoidClip && options.length > 1 ? options.filter((c) => c !== avoidClip) : options;
  return filtered[Math.floor(roll() * filtered.length) % filtered.length];
}

/** Match speech-bubble text directly to its matching clip when possible, avoiding back-to-back repeats. */
export function clipForLine(ctx: VoiceLineContext, avoidClip?: string, roll = Math.random): string | undefined {
  if (ctx.kind === 'haraciRefuse') return 'common/muie-baiazid.mp3';
  if (ctx.unitKind === 'preot') return PRIEST_CLIPS[ctx.kind] ?? 'priest/select.mp3';
  const lower = ctx.text.toLowerCase();
  // #4d stage-specific quirk clips (routine chatter keeps its random rotation below).
  if (ctx.kind === 'quirk') {
    if (ctx.faction === 'moldova') {
      // TODO(voice): swap for moldova/cursorul-la-cap.mp3 once recorded (docs/voice-recording-checklist.md).
      if (lower.includes('se îmbată')) return 'common/umbla-random.mp3';
      if (lower.includes('suntem razna')) return 'common/suntem-razna.mp3';
      if (lower.includes('mi-a trecut')) return 'moldova/munca-hai.mp3';
      if (lower.includes('atâta mă fuți') || lower.includes('cursorul la cap')) return 'moldova/italia.mp3';
      if (lower.includes('și, și vrei')) return pickDistinct(['moldova/si-vrei-2.mp3', 'moldova/si-vrei-3.mp3'], avoidClip, roll);
      if (lower.includes('și vrei')) return 'moldova/si-vrei-1.mp3';
    } else if (ctx.faction === 'dobrogea') {
      if (lower.includes('modul practice')) return 'dobrogea/modul-practice.mp3';
      if (lower.includes('prinzi regulile')) return 'dobrogea/prinzi-regulile.mp3';
    }
  }
  if (ctx.unitKind === 'stegar') {
    if (lower.includes('alergic')) return 'moldova/alergic.mp3';
    if (lower.includes('cap de bour')) return 'moldova/cap-de-bour.mp3';
    if (lower.includes('vânt')) return 'moldova/vint.mp3';
    if (lower.includes('metal')) return 'moldova/metal-stefan.mp3';
    if (lower.includes('auraș') || lower.includes('steag')) return 'moldova/auras-steag.mp3';
  }
  if (ctx.faction === 'moldova') {
    if (lower.includes('și vrei')) {
      return pickDistinct(['moldova/si-vrei-1.mp3', 'moldova/si-vrei-2.mp3', 'moldova/si-vrei-3.mp3'], avoidClip, roll);
    }
    if (lower.includes('cocioab')) {
      return pickDistinct(['moldova/cocioaba.mp3', 'moldova/cocioaba-gatul.mp3'], avoidClip, roll);
    }
    if (lower.includes('italia')) return 'moldova/italia.mp3';
    if (lower.includes('ardeal')) return 'moldova/veniti.mp3';
    if (lower.includes('cap de bour')) return 'moldova/cap-de-bour.mp3';
    if (lower.includes('metal')) return lower.includes('ștefan') ? 'moldova/metal-stefan.mp3' : 'moldova/metal-au.mp3';
    if (lower.includes('alergic')) return 'moldova/alergic.mp3';
    if (lower.includes('pumn')) return 'moldova/pumni.mp3';
    if (lower.includes('vânt')) return 'moldova/vint.mp3';
    if (lower.includes('văd ceva')) return 'moldova/ochielari.mp3';
    if (lower.includes('voltaj')) return 'moldova/voltaj.mp3';
    if (lower.includes('mai tare')) return 'moldova/mai-tare.mp3';
    if (lower.includes('înțeleg')) return 'moldova/nu-inteleg.mp3';
    if (lower.includes('astăzi aici')) return 'moldova/de-ce-aici.mp3';
    if (lower.includes('batem cu ei')) return 'moldova/ne-batem.mp3';
    if (lower.includes('victori')) return 'moldova/victorie.mp3';
    if (lower.includes('șase saci')) return 'moldova/sase-saci.mp3';
    if (lower.includes('munc')) return 'moldova/munca-hai.mp3';
  } else if (ctx.faction === 'ardeal') {
    if (lower.includes('nem tudom')) return 'ardeal/nem-tudom.mp3';
    if (lower.includes('cauți')) return 'ardeal/ce-cauti.mp3';
    if (lower.includes('înainte de munc')) return 'ardeal/inainte-munca.mp3';
    if (lower.includes('pălinc') || lower.includes('cunoaștem')) return 'ardeal/palinca-hai.mp3';
    if (lower.includes('cafă') || lower.includes('mâine ne apucăm')) {
      return lower.includes('apucăm') ? 'ardeal/maine-ne-apucam.mp3' : 'ardeal/maine-cafa.mp3';
    }
    if (lower.includes('mâine')) return 'ardeal/maine-cafa.mp3';
    if (lower.includes('moldoven')) return 'ardeal/nu-fac-nimic.mp3';
  } else if (ctx.faction === 'tara' || ctx.faction === 'oltenia') {
    if (ctx.faction === 'oltenia' && lower.includes('patru ore')) return 'oltenia/patru-ore.mp3';
    if (ctx.faction === 'oltenia' && lower.includes('toată lumea')) return 'oltenia/toata-lumea.mp3';
    if (ctx.faction === 'tara' && lower.includes('mall')) return 'tara/mall-tarani.mp3';
    if (lower.includes('boss')) return 'tara/da-boss.mp3';
    if (lower.includes('să știe')) return 'tara/sa-stie.mp3';
    if (lower.includes('faliment')) return 'tara/faliment.mp3';
    if (lower.includes('facem') && !lower.includes('producem')) return 'tara/facem-janica.mp3';
    if (lower.includes('auraș') && !lower.includes('steag')) return 'tara/auras-munca.mp3';
    if (lower.includes('auraș')) return 'tara/auras-munca.mp3';
    if (lower.includes('producem')) return 'tara/hai-producem.mp3';
    if (lower.includes('băiatule')) return 'tara/hai-baiatule.mp3';
    if (lower.includes('batem azi')) return 'tara/nu-ne-batem.mp3';
    if (lower.includes('față are')) return 'tara/ce-fata-are.mp3';
    if (lower.includes('sabia')) {
      return pickDistinct(['tara/baga-sabia.mp3', 'tara/sabia-teaca-nsfw.mp3', 'tara/natia-matii.mp3'], avoidClip, roll);
    }
  }
  if (lower.includes('eminescu')) return 'moldova/eminescu.mp3';
  if (lower.includes('intimidăr')) return 'common/puterea-intimidarii.mp3';
  if (lower.includes('biseric') && ctx.kind !== 'die') return 'common/biserica.mp3';
  if (lower.includes('turc') && ctx.kind === 'attack') return 'common/luptam-turcii.mp3';
  if (lower.includes('random') || (ctx.kind === 'drink' && lower.includes('îmbat'))) return 'common/umbla-random.mp3';
  const pool = VOICE_CLIPS[ctx.faction]?.[ctx.kind];
  return pool ? pickDistinct(pool, avoidClip, roll) : undefined;
}

/** Routine unit chatter speaks half the time (2/4 clicks) so units aren't noisy on every command. */
export const UNIT_VOICE_CHANCE = 0.5;

export function shouldPlayVoice(context: VoiceLineContext, roll = Math.random): boolean {
  if (context.kind === 'quirk') return true;
  if (context.unitKind !== undefined && context.kind !== 'taunt') {
    return roll() < UNIT_VOICE_CHANCE;
  }
  return true;
}

type Wave = OscillatorType;

/**
 * Procedural Web Audio sound effects plus recorded Romanian voice clips and a
 * pluggable voice-line hook. Falls back cleanly to chirps when offline or uncached.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private ttsEnabled: boolean;
  private voiceHook: VoiceLineHook | null = null;
  private readonly lastPlayed = new Map<string, number>();
  private readonly bufferCache = new Map<string, AudioBuffer | 'loading' | 'failed'>();
  private priestManifest: Set<string> | 'loading' | null = null;
  private activeVoice: AudioBufferSourceNode | null = null;
  private lastClip: string | null = null;

  constructor() {
    this.muted = this.readPref(MUTE_KEY);
    this.ttsEnabled = this.readPref(TTS_KEY);
  }

  private readPref(key: string): boolean {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  isTtsEnabled(): boolean {
    return this.ttsEnabled;
  }

  toggleTts(): boolean {
    this.ttsEnabled = !this.ttsEnabled;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TTS_KEY, this.ttsEnabled ? '1' : '0');
      } catch {
        // ignore storage errors
      }
    }
    return this.ttsEnabled;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted && this.activeVoice) {
      try {
        this.activeVoice.stop();
      } catch {
        // already stopped
      }
      this.activeVoice = null;
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0');
      } catch {
        // ignore storage errors in restricted WebViews
      }
    }
    if (!this.muted) this.unlock();
    return this.muted;
  }

  setVoiceHook(hook: VoiceLineHook | null): void {
    this.voiceHook = hook;
  }

  /** Call from a user gesture to satisfy browser / WebView autoplay policies. */
  unlock(): void {
    if (this.muted || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  private ready(key: string, cooldownMs: number): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const now = performance.now();
    const prev = this.lastPlayed.get(key) ?? -Infinity;
    if (now - prev < cooldownMs) return null;
    this.lastPlayed.set(key, now);
    return this.ctx;
  }

  private tone(
    ctx: AudioContext,
    freq: number,
    endFreq: number,
    duration: number,
    type: Wave,
    gain: number,
    delay = 0,
  ): void {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(amp).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.01);
  }

  play(kind: SfxKind): void {
    const cooldown =
      kind === 'hit'
        ? 90
        : kind === 'gun'
          ? 80
          : kind === 'cannon' || kind === 'metal'
            ? 140
            : kind === 'die' || kind === 'misfire'
              ? 120
              : 40;
    const ctx = this.ready(kind, cooldown);
    if (!ctx) return;

    switch (kind) {
      case 'select':
        this.tone(ctx, 520, 620, 0.05, 'triangle', 0.06);
        break;
      case 'order':
        this.tone(ctx, 380, 460, 0.06, 'triangle', 0.06);
        break;
      case 'hit':
        this.tone(ctx, 180, 75, 0.07, 'square', 0.05);
        break;
      case 'die':
        this.tone(ctx, 260, 95, 0.18, 'sawtooth', 0.05);
        break;
      case 'built':
        this.tone(ctx, 392, 392, 0.08, 'triangle', 0.07, 0);
        this.tone(ctx, 523, 523, 0.14, 'triangle', 0.07, 0.07);
        break;
      case 'train':
        this.tone(ctx, 440, 587, 0.09, 'triangle', 0.06);
        break;
      case 'distill':
        this.tone(ctx, 300, 620, 0.09, 'sine', 0.06);
        break;
      case 'era':
        this.tone(ctx, 392, 392, 0.1, 'triangle', 0.08, 0);
        this.tone(ctx, 494, 494, 0.1, 'triangle', 0.08, 0.09);
        this.tone(ctx, 587, 587, 0.1, 'triangle', 0.08, 0.18);
        this.tone(ctx, 784, 784, 0.24, 'triangle', 0.09, 0.27);
        break;
      case 'bribeOk':
        this.tone(ctx, 880, 1175, 0.08, 'sine', 0.07, 0);
        this.tone(ctx, 1175, 1318, 0.1, 'sine', 0.06, 0.07);
        break;
      case 'bribeFail':
        this.tone(ctx, 220, 140, 0.16, 'sawtooth', 0.06);
        break;
      case 'haraci':
        this.tone(ctx, 220, 220, 0.14, 'sawtooth', 0.06, 0);
        this.tone(ctx, 208, 196, 0.22, 'sawtooth', 0.06, 0.15);
        break;
      case 'raid':
        this.tone(ctx, 165, 165, 0.14, 'sawtooth', 0.08, 0);
        this.tone(ctx, 220, 196, 0.25, 'sawtooth', 0.08, 0.14);
        break;
      case 'palinca':
        this.tone(ctx, 330, 494, 0.09, 'sine', 0.07, 0);
        this.tone(ctx, 494, 660, 0.12, 'sine', 0.07, 0.08);
        break;
      case 'taunt':
        this.tone(ctx, 294, 440, 0.12, 'square', 0.06, 0);
        this.tone(ctx, 440, 392, 0.12, 'square', 0.05, 0.1);
        break;
      case 'rezolvaOk':
        this.tone(ctx, 523, 784, 0.14, 'triangle', 0.07);
        break;
      case 'rezolvaFail':
        this.tone(ctx, 311, 185, 0.2, 'sawtooth', 0.06);
        break;
      case 'plaja':
        this.tone(ctx, 440, 554, 0.12, 'sine', 0.06, 0);
        this.tone(ctx, 554, 659, 0.16, 'sine', 0.06, 0.1);
        break;
      case 'iures':
        this.tone(ctx, 330, 587, 0.1, 'sawtooth', 0.07, 0);
        this.tone(ctx, 587, 784, 0.14, 'sawtooth', 0.07, 0.09);
        break;
      case 'research':
        this.tone(ctx, 440, 660, 0.11, 'sine', 0.07, 0);
        this.tone(ctx, 660, 880, 0.15, 'sine', 0.07, 0.1);
        break;
      case 'scandal':
        this.tone(ctx, 640, 410, 0.08, 'square', 0.045, 0);
        this.tone(ctx, 480, 720, 0.08, 'square', 0.045, 0.07);
        break;
      case 'win':
        this.tone(ctx, 523, 523, 0.12, 'triangle', 0.09, 0);
        this.tone(ctx, 659, 659, 0.12, 'triangle', 0.09, 0.11);
        this.tone(ctx, 784, 784, 0.14, 'triangle', 0.09, 0.22);
        this.tone(ctx, 1046, 1046, 0.35, 'triangle', 0.1, 0.34);
        break;
      case 'lose':
        this.tone(ctx, 330, 311, 0.18, 'sawtooth', 0.07, 0);
        this.tone(ctx, 294, 247, 0.22, 'sawtooth', 0.07, 0.18);
        this.tone(ctx, 220, 165, 0.38, 'sawtooth', 0.07, 0.38);
        break;
      case 'save':
        this.tone(ctx, 587, 880, 0.09, 'sine', 0.06);
        break;
      case 'chant':
        this.tone(ctx, 294, 294, 0.24, 'sine', 0.055, 0);
        this.tone(ctx, 440, 440, 0.24, 'triangle', 0.035, 0.03);
        break;
      case 'convert':
        this.tone(ctx, 392, 392, 0.1, 'sine', 0.07, 0);
        this.tone(ctx, 494, 494, 0.1, 'sine', 0.07, 0.08);
        this.tone(ctx, 587, 587, 0.12, 'triangle', 0.07, 0.16);
        this.tone(ctx, 784, 784, 0.26, 'sine', 0.08, 0.24);
        break;
      case 'blessing':
        this.tone(ctx, 262, 262, 0.26, 'sine', 0.055, 0);
        this.tone(ctx, 330, 330, 0.24, 'sine', 0.05, 0.04);
        this.tone(ctx, 392, 392, 0.24, 'triangle', 0.045, 0.08);
        this.tone(ctx, 523, 523, 0.28, 'sine', 0.05, 0.12);
        break;
      case 'faithCountdown':
        this.tone(ctx, 220, 220, 0.36, 'triangle', 0.075, 0);
        this.tone(ctx, 330, 330, 0.32, 'sine', 0.06, 0.02);
        this.tone(ctx, 440, 440, 0.38, 'sine', 0.05, 0.18);
        break;
      case 'gun':
        this.tone(ctx, 840, 130, 0.055, 'sawtooth', 0.055, 0);
        this.tone(ctx, 420, 95, 0.04, 'square', 0.04, 0.006);
        break;
      case 'cannon':
        this.tone(ctx, 128, 30, 0.26, 'triangle', 0.1, 0);
        this.tone(ctx, 85, 28, 0.22, 'sawtooth', 0.075, 0.012);
        break;
      case 'misfire':
        this.tone(ctx, 480, 320, 0.03, 'square', 0.045, 0);
        this.tone(ctx, 240, 95, 0.09, 'triangle', 0.045, 0.035);
        break;
      case 'metal':
        this.tone(ctx, 740, 710, 0.18, 'triangle', 0.06, 0);
        this.tone(ctx, 1110, 1080, 0.14, 'sine', 0.04, 0.015);
        break;
    }
  }

  private playLiturgicalTone(ctx: AudioContext, kind: VoiceEventKind): void {
    switch (kind) {
      case 'convert':
        this.tone(ctx, 349, 523, 0.14, 'sine', 0.055, 0);
        this.tone(ctx, 523, 698, 0.18, 'triangle', 0.045, 0.09);
        break;
      case 'chant':
        this.tone(ctx, 294, 294, 0.18, 'sine', 0.05, 0);
        this.tone(ctx, 440, 440, 0.18, 'sine', 0.035, 0.02);
        break;
      case 'blessing':
        this.tone(ctx, 262, 262, 0.2, 'sine', 0.045, 0);
        this.tone(ctx, 330, 330, 0.18, 'sine', 0.04, 0.04);
        this.tone(ctx, 392, 392, 0.2, 'sine', 0.04, 0.08);
        break;
      case 'heal':
        this.tone(ctx, 392, 523, 0.14, 'sine', 0.05, 0);
        break;
      case 'die':
        this.tone(ctx, 294, 220, 0.22, 'sine', 0.05, 0);
        break;
      default:
        this.tone(ctx, 330, 330, 0.13, 'sine', 0.045, 0);
        this.tone(ctx, 392, 392, 0.14, 'sine', 0.04, 0.04);
        break;
    }
  }

  private ensurePriestManifest(): void {
    if (this.priestManifest !== null || typeof fetch === 'undefined') return;
    this.priestManifest = 'loading';
    void fetch('./voices/priest/manifest.json')
      .then((res) => (res.ok ? (res.json() as Promise<{ clips?: unknown }>) : { clips: [] }))
      .then((data) => {
        const clips = Array.isArray(data?.clips) ? data.clips : [];
        const set = new Set<string>();
        for (const item of clips) {
          if (typeof item !== 'string' || !item) continue;
          set.add(item.startsWith('priest/') ? item : `priest/${item}`);
        }
        this.priestManifest = set;
      })
      .catch(() => {
        this.priestManifest = new Set();
      });
  }

  private playClip(ctx: AudioContext, relPath: string): boolean {
    if (typeof fetch === 'undefined') return false;
    if (relPath.startsWith('priest/')) {
      if (this.priestManifest === null) this.ensurePriestManifest();
      if (!(this.priestManifest instanceof Set) || !this.priestManifest.has(relPath)) {
        return false;
      }
    }
    const cached = this.bufferCache.get(relPath);
    if (cached === 'failed') return false;
    if (cached && cached !== 'loading') {
      this.startBuffer(ctx, cached);
      return true;
    }
    if (cached !== 'loading') {
      this.bufferCache.set(relPath, 'loading');
      void fetch(`./voices/${relPath}`)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('HTTP ' + res.status))))
        .then((arr) => ctx.decodeAudioData(arr))
        .then((buf) => {
          this.bufferCache.set(relPath, buf);
          if (!this.muted && ctx.state === 'running' && !this.activeVoice) {
            this.startBuffer(ctx, buf);
          }
        })
        .catch(() => {
          this.bufferCache.set(relPath, 'failed');
        });
    }
    return true;
  }

  private startBuffer(ctx: AudioContext, buf: AudioBuffer): void {
    if (this.activeVoice) {
      try {
        this.activeVoice.stop();
      } catch {
        // ignore if already ended
      }
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0.55;
    src.buffer = buf;
    src.connect(gain).connect(ctx.destination);
    src.onended = () => {
      if (this.activeVoice === src) this.activeVoice = null;
    };
    this.activeVoice = src;
    src.start();
  }

  /**
   * Called whenever a unit or building utters a line. Routes to `voiceHook`
   * if registered, otherwise plays a matched voice clip or falls back to a chirp.
   */
  voice(context: VoiceLineContext, roll = Math.random): void {
    if (this.muted) return;
    if (!shouldPlayVoice(context, roll)) return;
    if (this.voiceHook) {
      this.voiceHook(context);
      return;
    }
    const clip =
      context.unitKind === 'smecher' ? undefined : clipForLine(context, this.lastClip ?? undefined, roll);
    const cooldown = context.kind === 'haraciRefuse' ? 0 : clip ? 750 : 220;
    const ctx = this.ready('voice', cooldown);
    if (!ctx) return;
    if (clip && this.playClip(ctx, clip)) {
      this.lastClip = clip;
      return;
    }

    if (
      this.ttsEnabled &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    ) {
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(context.text);
        u.lang = 'ro-RO';
        u.rate = context.faction === 'ardeal' ? 0.85 : context.faction === 'oltenia' ? 1.18 : 1.05;
        u.pitch = context.unitKind === 'smecher' ? 0.9 : 1.0;
        window.speechSynthesis.speak(u);
        return;
      } catch {
        // fall back to synth chirp
      }
    }

    if (context.unitKind === 'preot') {
      this.playLiturgicalTone(ctx, context.kind);
      return;
    }

    const base = FACTION_BASE_HZ[context.faction] + (context.unitKind === 'smecher' ? 75 : 0);
    const jitter = (context.text.length % 5) * 14;
    const f1 = base + jitter;
    const f2 = context.kind === 'die' ? f1 * 0.72 : f1 * 1.18;
    this.tone(ctx, f1, f2, 0.065, 'triangle', 0.04, 0);
    if (context.text.length > 14) {
      this.tone(ctx, f2, f1 * 1.05, 0.055, 'triangle', 0.035, 0.065);
    }
  }
}
