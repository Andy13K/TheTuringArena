import * as Tone from 'tone';

type AudioScene = 'landing' | 'lobby' | 'game' | 'voting' | 'results' | 'reveal' | 'none';
type SfxName = 'click' | 'hover' | 'send' | 'vote' | 'start' | 'reveal' | 'countdown' | 'revealWin' | 'revealLoss' | 'result' | 'error' | 'success' | 'aiMessage';

interface AudioPrefs {
  enabled: boolean;
  music: boolean;
  sfx: boolean;
  volume: number;
  version: number;
}

type Listener = (prefs: AudioPrefs) => void;

const STORAGE_KEY = 'turing_arena_audio_prefs';

const DEFAULT_PREFS: AudioPrefs = {
  enabled: true,
  music: true,
  sfx: true,
  volume: 0.9,
  version: 3,
};

type MusicPattern = {
  bpm: number;
  bass: string[];
  bassAlt: string[];
  melody: Array<string | null>;
  melodyAlt: Array<string | null>;
  dropMelody: Array<string | null>;
  chords: string[][];
  chordsAlt: string[][];
  kick: boolean[];
  snare: boolean[];
  hat: boolean[];
};

const musicPatterns: Record<Exclude<AudioScene, 'none'>, MusicPattern> = {
  landing: {
    bpm: 140,
    bass: ['F1', 'F1', 'Gb1', 'Eb1', 'F1', 'C1', 'Db1', 'Eb1'],
    bassAlt: ['Db1', 'Eb1', 'F1', 'C1', 'Bb0', 'C1', 'Db1', 'F1'],
    melody: ['F4', null, 'C5', null, null, 'Gb4', null, null],
    melodyAlt: ['Db5', null, null, 'C5', null, 'Ab4', null, 'Gb4'],
    dropMelody: ['F4', 'C5', null, 'Gb4', 'Db5', null, 'C5', 'Ab4'],
    chords: [['F2', 'C3', 'Gb3'], ['Db2', 'Ab2', 'F3'], ['Eb2', 'Bb2', 'Gb3'], ['C2', 'G2', 'Eb3']],
    chordsAlt: [['Db2', 'Ab2', 'F3'], ['Eb2', 'Bb2', 'Gb3'], ['F2', 'C3', 'Gb3'], ['C2', 'G2', 'Eb3']],
    kick: [true, false, false, true, true, false, false, true],
    snare: [false, false, true, false, false, false, true, false],
    hat: [true, false, false, true, true, false, true, false],
  },
  lobby: {
    bpm: 110,
    bass: ['F#2', 'F#2', 'E2', 'C#2'],
    bassAlt: ['B1', 'C#2', 'E2', 'F#2'],
    melody: ['C#5', null, 'B4', null, 'G#4', null, 'F#4', null],
    melodyAlt: ['F#4', 'G#4', null, 'B4', null, 'C#5', 'B4', null],
    dropMelody: ['C#5', 'E5', null, 'F#5', 'E5', null, 'B4', 'G#4'],
    chords: [['F#3', 'A3', 'C#4'], ['E3', 'G#3', 'B3'], ['C#3', 'E3', 'G#3'], ['B2', 'D#3', 'F#3']],
    chordsAlt: [['B2', 'D#3', 'F#3'], ['C#3', 'E3', 'G#3'], ['E3', 'G#3', 'B3'], ['F#3', 'A3', 'C#4']],
    kick: [true, false, false, true, true, false, false, false],
    snare: [false, false, true, false, false, false, true, false],
    hat: [true, false, true, false, true, true, false, true],
  },
  game: {
    bpm: 122,
    bass: ['E2', 'B1', 'C2', 'D2'],
    bassAlt: ['C2', 'D2', 'E2', 'B1'],
    melody: ['G4', null, 'B4', 'A4', 'E4', null, 'D5', 'B4'],
    melodyAlt: ['E4', 'G4', null, 'A4', 'B4', null, 'D5', null],
    dropMelody: ['B4', 'D5', 'E5', 'D5', 'B4', 'A4', 'G4', null],
    chords: [['E3', 'G3', 'B3'], ['B2', 'D3', 'F#3'], ['C3', 'E3', 'G3'], ['D3', 'F#3', 'A3']],
    chordsAlt: [['C3', 'E3', 'G3'], ['D3', 'F#3', 'A3'], ['E3', 'G3', 'B3'], ['B2', 'D3', 'F#3']],
    kick: [true, false, false, true, false, true, false, false],
    snare: [false, false, true, false, false, false, true, false],
    hat: [true, false, true, true, true, false, true, true],
  },
  voting: {
    bpm: 132,
    bass: ['F2', 'C2', 'Eb2', 'Bb1'],
    bassAlt: ['Eb2', 'Bb1', 'F2', 'C2'],
    melody: ['C5', null, 'Eb5', 'F5', 'G5', null, 'F5', 'Eb5'],
    melodyAlt: ['G4', 'C5', null, 'Eb5', 'F5', null, 'C5', null],
    dropMelody: ['C5', 'Eb5', 'G5', 'F5', 'Eb5', 'C5', 'Bb4', null],
    chords: [['F3', 'Ab3', 'C4'], ['C3', 'Eb3', 'G3'], ['Eb3', 'G3', 'Bb3'], ['Bb2', 'D3', 'F3']],
    chordsAlt: [['Eb3', 'G3', 'Bb3'], ['Bb2', 'D3', 'F3'], ['F3', 'Ab3', 'C4'], ['C3', 'Eb3', 'G3']],
    kick: [true, false, true, false, true, false, true, false],
    snare: [false, false, true, false, false, false, true, false],
    hat: [true, true, true, true, true, true, true, true],
  },
  results: {
    bpm: 104,
    bass: ['C2', 'E2', 'F2', 'G2'],
    bassAlt: ['F2', 'G2', 'C2', 'E2'],
    melody: ['G4', 'C5', null, 'E5', 'D5', null, 'C5', null],
    melodyAlt: ['E4', 'G4', 'C5', null, 'D5', null, 'G4', null],
    dropMelody: ['C5', 'D5', 'E5', 'G5', 'E5', 'D5', 'C5', null],
    chords: [['C4', 'E4', 'G4'], ['E3', 'G3', 'B3'], ['F3', 'A3', 'C4'], ['G3', 'B3', 'D4']],
    chordsAlt: [['F3', 'A3', 'C4'], ['G3', 'B3', 'D4'], ['C4', 'E4', 'G4'], ['E3', 'G3', 'B3']],
    kick: [true, false, false, false, true, false, false, false],
    snare: [false, false, true, false, false, false, true, false],
    hat: [true, false, true, false, true, false, true, false],
  },
  reveal: {
    bpm: 96,
    bass: ['F1', 'Gb1', 'G1', 'Ab1'],
    bassAlt: ['Ab1', 'G1', 'Gb1', 'F1'],
    melody: ['C4', null, 'Gb4', null, 'F4', null, 'C4', null],
    melodyAlt: ['F4', null, 'C4', null, 'Gb4', null, 'F4', null],
    dropMelody: ['C4', 'Gb4', 'F4', null, 'C4', 'Ab4', 'G4', null],
    chords: [['F2', 'C3', 'Gb3'], ['Gb2', 'D3', 'G3'], ['G2', 'D3', 'Ab3'], ['Ab2', 'Eb3', 'A3']],
    chordsAlt: [['Ab2', 'Eb3', 'A3'], ['G2', 'D3', 'Ab3'], ['Gb2', 'D3', 'G3'], ['F2', 'C3', 'Gb3']],
    kick: [true, false, false, false, true, false, false, false],
    snare: [false, false, true, false, false, false, true, false],
    hat: [true, false, true, false, true, false, true, false],
  },
};

class AudioService {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicVolume: Tone.Volume | null = null;
  private toneDisposables: Array<{ dispose: () => void }> = [];
  private prefs: AudioPrefs = this.loadPrefs();
  private listeners = new Set<Listener>();
  private scene: AudioScene = 'none';
  private lastHoverAt = 0;
  private urgency = 0;
  private baseBpm = 120;

  getPrefs() {
    return { ...this.prefs };
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    listener(this.getPrefs());
    return () => { this.listeners.delete(listener); };
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    const music = ctx.createGain();
    const sfx = ctx.createGain();

    master.connect(ctx.destination);
    music.connect(master);
    sfx.connect(master);

    this.ctx = ctx;
    this.masterGain = master;
    this.musicGain = music;
    this.sfxGain = sfx;
    this.applyPrefs();
  }

  unlock() {
    this.init();
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
    void Tone.start();
    if (this.scene !== 'none') this.startScene(this.scene);
  }

  setEnabled(enabled: boolean) {
    this.prefs.enabled = enabled;
    this.persist();
    this.applyPrefs();
    if (enabled) this.unlock();
  }

  toggleEnabled() {
    this.setEnabled(!this.prefs.enabled);
  }

  setMusic(music: boolean) {
    this.prefs.music = music;
    this.persist();
    this.applyPrefs();
    if (music) this.startScene(this.scene);
  }

  setSfx(sfx: boolean) {
    this.prefs.sfx = sfx;
    this.persist();
    this.applyPrefs();
  }

  setVolume(volume: number) {
    this.prefs.volume = Math.max(0, Math.min(1, volume));
    this.persist();
    this.applyPrefs();
  }

  startScene(scene: AudioScene) {
    const previousScene = this.scene;
    this.scene = scene;
    this.urgency = 0;
    if (!this.prefs.enabled || !this.prefs.music || scene === 'none') {
      this.stopScene();
      return;
    }

    this.init();
    if (this.ctx?.state === 'suspended') return;
    if (this.toneDisposables.length && previousScene === scene) return;

    this.stopScene();
    this.startToneMusic(scene);
  }

  setUrgency(value: number) {
    const urgency = Math.max(0, Math.min(1, value || 0));
    if (Math.abs(urgency - this.urgency) < 0.04) return;
    this.urgency = urgency;
    if (!this.prefs.enabled || !this.prefs.music) return;
    if (this.scene !== 'game' && this.scene !== 'voting') return;
    const targetBpm = this.baseBpm * (1 + urgency * 0.18);
    try {
      Tone.Transport.bpm.rampTo(targetBpm, 0.45);
      if (this.musicVolume) {
        const musicVolume = Math.max(0.001, this.prefs.volume);
        this.musicVolume.volume.rampTo(Tone.gainToDb(musicVolume * (0.45 + urgency * 0.12)), 0.45);
      }
    } catch {}
  }

  stopScene() {
    Tone.Transport.stop();
    Tone.Transport.cancel();
    for (const node of this.toneDisposables) node.dispose();
    this.toneDisposables = [];
    this.urgency = 0;
  }

  playSfx(name: SfxName) {
    if (!this.prefs.enabled || !this.prefs.sfx) return;
    this.init();
    if (!this.ctx || !this.sfxGain || this.ctx.state === 'suspended') return;

    if (name === 'reveal') {
      this.playReveal();
      return;
    }
    if (name === 'revealWin' || name === 'revealLoss') {
      this.playRevealFinal(name === 'revealWin');
      return;
    }

    const patterns: Record<Exclude<SfxName, 'reveal' | 'revealWin' | 'revealLoss'>, Array<[number, number, number]>> = {
      click: [[420, 0.045, 0.11]],
      hover: [[620, 0.022, 0.036]],
      send: [[520, 0.045, 0.09], [780, 0.055, 0.072]],
      vote: [[260, 0.065, 0.14], [390, 0.055, 0.09]],
      start: [[180, 0.09, 0.14], [360, 0.13, 0.105], [720, 0.095, 0.078]],
      countdown: [[220, 0.1, 0.2], [110, 0.08, 0.12], [55, 0.08, 0.08]],
      result: [[330, 0.08, 0.096], [495, 0.11, 0.082]],
      error: [[160, 0.09, 0.13], [120, 0.11, 0.095]],
      success: [[520, 0.052, 0.09], [660, 0.07, 0.078], [880, 0.09, 0.068]],
      aiMessage: [[740, 0.035, 0.088], [370, 0.06, 0.075]],
    };

    let offset = 0;
    for (const [freq, duration, gain] of patterns[name]) {
      this.tone(freq, duration, gain, offset, name === 'error' ? 'sawtooth' : 'sine');
      offset += duration * 0.65;
    }
  }

  playHover() {
    const now = performance.now();
    if (now - this.lastHoverAt < 90) return;
    this.lastHoverAt = now;
    this.playSfx('hover');
  }

  private playReveal() {
    if (!this.ctx || !this.sfxGain) return;
    this.tone(72, 0.55, 0.18, 0, 'sawtooth', 42);
    this.tone(144, 0.28, 0.13, 0.1, 'square', 72);
    this.noiseBurst(0.22, 0.09);
  }

  private playRevealFinal(humansWin: boolean) {
    if (!this.ctx || !this.sfxGain) return;
    if (humansWin) {
      this.tone(196, 0.14, 0.16, 0, 'triangle');
      this.tone(294, 0.16, 0.15, 0.09, 'triangle');
      this.tone(392, 0.2, 0.14, 0.2, 'sine');
      this.tone(588, 0.3, 0.13, 0.36, 'sine');
      this.tone(784, 0.24, 0.09, 0.62, 'triangle');
      this.noiseBurst(0.28, 0.08);
      this.noiseBurst(0.72, 0.06);
    } else {
      this.tone(196, 0.18, 0.16, 0, 'sawtooth', 80);
      this.tone(147, 0.28, 0.15, 0.13, 'square', 58);
      this.tone(98, 0.48, 0.14, 0.34, 'sawtooth', 34);
      this.tone(73, 0.62, 0.12, 0.78, 'sawtooth', 22);
      this.noiseBurst(0.24, 0.1);
      this.noiseBurst(0.86, 0.08);
    }
  }

  private startToneMusic(scene: Exclude<AudioScene, 'none'>) {
    this.ensureToneOutput();
    if (!this.musicVolume) return;
    if (scene === 'landing') {
      this.startLandingSong();
      return;
    }

    const sceneName = this.scene as AudioScene;
    const pattern = musicPatterns[scene];
    this.baseBpm = pattern.bpm;
    Tone.Transport.bpm.value = pattern.bpm;
    Tone.Transport.swing = sceneName === 'landing' || scene === 'lobby' ? 0.08 : 0.03;
    Tone.Transport.swingSubdivision = '16n';
    let section = 0;

    const bass = new Tone.MonoSynth({
      oscillator: { type: sceneName === 'landing' ? 'square' : scene === 'lobby' ? 'triangle' : scene === 'game' || scene === 'voting' ? 'square' : 'triangle' },
      envelope: scene === 'lobby'
        ? { attack: 0.015, decay: 0.18, sustain: 0.3, release: 0.22 }
        : sceneName === 'landing'
          ? { attack: 0.005, decay: 0.1, sustain: 0.18, release: 0.08 }
          : { attack: 0.01, decay: 0.16, sustain: 0.25, release: 0.12 },
      filterEnvelope: { attack: 0.01, decay: 0.12, sustain: 0.2, release: 0.1, baseFrequency: scene === 'lobby' ? 140 : sceneName === 'landing' ? 70 : 160, octaves: scene === 'lobby' ? 1.8 : sceneName === 'landing' ? 2.4 : 2.4 },
    }).connect(this.musicVolume);
    bass.volume.value = sceneName === 'landing' ? -7 : scene === 'lobby' ? -12 : scene === 'reveal' ? -14 : -10;

    const chord = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'sine' },
      envelope: scene === 'lobby'
        ? { attack: 0.04, decay: 0.22, sustain: 0.2, release: 0.55 }
        : { attack: 0.02, decay: 0.2, sustain: 0.18, release: 0.5 },
    }).connect(this.musicVolume);
    chord.volume.value = sceneName === 'landing' ? -15 : scene === 'lobby' ? -19 : -18;

    const lead = new Tone.Synth({
      oscillator: { type: sceneName === 'landing' ? 'sine' : 'sine' },
      envelope: scene === 'lobby'
        ? { attack: 0.01, decay: 0.09, sustain: 0.12, release: 0.22 }
        : sceneName === 'landing'
          ? { attack: 0.01, decay: 0.14, sustain: 0.18, release: 0.32 }
          : { attack: 0.005, decay: 0.08, sustain: 0.12, release: 0.18 },
    }).connect(this.musicVolume);
    lead.volume.value = sceneName === 'landing' ? -11 : scene === 'lobby' ? -15 : -14;

    const kick = new Tone.MembraneSynth({
      pitchDecay: 0.035,
      octaves: 5,
      envelope: { attack: 0.001, decay: 0.26, sustain: 0, release: 0.05 },
    }).connect(this.musicVolume);
    kick.volume.value = sceneName === 'landing' ? -10 : -11;

    const snare = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.04 },
    }).connect(this.musicVolume);
    snare.volume.value = sceneName === 'landing' ? -18 : -18;

    const hat = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: scene === 'lobby' ? 0.09 : 0.035, release: 0.01 },
      harmonicity: scene === 'lobby' ? 2.8 : 5.1,
      modulationIndex: scene === 'lobby' ? 8 : 18,
      resonance: scene === 'lobby' ? 900 : 2100,
    }).connect(this.musicVolume);
    hat.volume.value = sceneName === 'landing' ? -28 : scene === 'lobby' ? -27 : -25;

    const landingNodes: Array<{ dispose: () => void }> = [];
    let wobble: Tone.MonoSynth | null = null;
    let arpeggio: Tone.FMSynth | null = null;
    let riser: Tone.NoiseSynth | null = null;

    if (sceneName === 'landing') {
      const wobbleFilter = new Tone.AutoFilter({
        frequency: '8n',
        baseFrequency: 80,
        octaves: 4.2,
        depth: 0.92,
        wet: 0.85,
      }).connect(this.musicVolume).start();
      const wobbleDrive = new Tone.Distortion(0.42).connect(wobbleFilter);
      wobble = new Tone.MonoSynth({
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.002, decay: 0.12, sustain: 0.36, release: 0.05 },
        filterEnvelope: { attack: 0.004, decay: 0.1, sustain: 0.18, release: 0.06, baseFrequency: 70, octaves: 3.8 },
      }).connect(wobbleDrive);
      wobble.volume.value = -16;

      const arpDelay = new Tone.FeedbackDelay('8n', 0.28).connect(this.musicVolume);
      arpeggio = new Tone.FMSynth({
        harmonicity: 1.5,
        modulationIndex: 7,
        envelope: { attack: 0.002, decay: 0.08, sustain: 0.05, release: 0.12 },
        modulationEnvelope: { attack: 0.01, decay: 0.08, sustain: 0.05, release: 0.1 },
      }).connect(arpDelay);
      arpeggio.volume.value = -18;

      riser = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.08, decay: 0.22, sustain: 0, release: 0.04 },
      }).connect(this.musicVolume);
      riser.volume.value = -24;

      landingNodes.push(wobbleFilter, wobbleDrive, wobble, arpDelay, arpeggio, riser);
    }

    const bassSeq = new Tone.Sequence((time, index) => {
      const notes = sceneName === 'landing' && (section === 3 || section === 5) ? pattern.bassAlt : section === 3 ? pattern.bassAlt : pattern.bass;
      bass.triggerAttackRelease(notes[index % notes.length], scene === 'lobby' ? '8n' : sceneName === 'landing' && (section === 2 || section === 4) ? '16n' : section === 0 || section === 5 ? '4n' : '8n', time);
      if (sceneName === 'landing' && (section === 2 || section === 4) && index % 2 === 0) {
        bass.triggerAttackRelease(notes[index % notes.length], '32n', time + Tone.Time('16n').toSeconds() * 0.55);
      }
    }, sceneName === 'landing' ? [0, 1, 2, 3, 4, 5, 6, 7] : [0, 1, 2, 3], sceneName === 'landing' ? '4n' : '2n');
    const chordSeq = new Tone.Sequence((time, index) => {
      if (section === 0 && index % 2 === 1) return;
      const chords = sceneName === 'landing' && (section === 3 || section === 5) ? pattern.chordsAlt : section === 3 ? pattern.chordsAlt : pattern.chords;
      const duration = sceneName === 'landing' && (section === 2 || section === 4) ? '8n' : scene === 'lobby' ? '2n' : section === 3 ? '4n' : '2n';
      chord.triggerAttackRelease(chords[index % chords.length], duration, time);
    }, [0, 1, 2, 3], '2n');
    const leadSeq = new Tone.Sequence((time, index) => {
      const landingIntro = ['F4', null, null, 'C5', null, 'Gb4', null, null];
      const landingBuild = ['F4', 'Ab4', null, 'C5', 'Gb4', null, 'C5', null];
      const landingBreak = ['Db5', null, null, 'C5', null, 'Ab4', null, null];
      const landingRedrop = ['C5', 'F5', 'Gb5', null, 'Ab5', 'Gb5', 'F5', 'C5'];
      const landingOutro = ['F4', null, null, null, 'C4', null, null, null];
      const melody = sceneName === 'landing'
        ? section === 0 ? landingIntro
          : section === 1 ? landingBuild
          : section === 2 ? pattern.dropMelody
          : section === 3 ? landingBreak
          : section === 4 ? landingRedrop
          : landingOutro
        : section === 2 ? pattern.dropMelody : section === 3 ? pattern.melodyAlt : pattern.melody;
      const note = melody[index % melody.length];
      if (note) lead.triggerAttackRelease(note, scene === 'lobby' ? '16n' : '16n', time);
      if (scene !== 'lobby' && (section === 2 || section === 4) && note && index % 2 === 0) {
        lead.triggerAttackRelease(note, '32n', time + Tone.Time('16n').toSeconds() * 0.52);
      }
    }, [0, 1, 2, 3, 4, 5, 6, 7], '8n');
    const landingWobbleSeq = new Tone.Sequence((time, index) => {
      if (sceneName !== 'landing' || !wobble || (section !== 2 && section !== 4)) return;
      const notes = section === 4
        ? ['Db1', 'F1', 'C1', 'F1', 'Gb1', 'F1', 'C2', 'Bb0']
        : ['F1', 'F1', 'C2', 'F1', 'Gb1', 'F1', 'Eb1', 'C1'];
      wobble.triggerAttackRelease(notes[index % notes.length], index % 2 === 0 ? '16n' : '32n', time);
    }, [0, 1, 2, 3, 4, 5, 6, 7], '16n');
    const landingArpSeq = new Tone.Sequence((time, index) => {
      if (sceneName !== 'landing' || !arpeggio || section === 0 || section === 5) return;
      const notes = section === 2
        ? ['C5', 'F5', 'Gb5', 'C6', 'Ab5', 'Gb5', 'F5', 'C5']
        : section === 4
          ? ['F5', 'C6', 'Ab5', 'Gb5', 'C6', 'Db6', 'C6', 'Ab5']
          : section === 3
            ? ['Db5', null, 'C5', null, 'Ab4', null, 'Gb4', null]
            : ['F4', 'C5', 'Gb4', 'C5', 'Ab4', 'C5', 'Gb4', 'F4'];
      const arpNote = notes[index % notes.length];
      if (!arpNote) return;
      arpeggio.triggerAttackRelease(arpNote, '32n', time);
    }, [0, 1, 2, 3, 4, 5, 6, 7], '16n');
    const drumSeq = new Tone.Sequence((time, index) => {
      const quietLanding = sceneName === 'landing' && (section === 0 || section === 5);
      const breakLanding = sceneName === 'landing' && section === 3;
      if (!breakLanding && (!quietLanding || index === 0 || index === 4) && pattern.kick[index]) kick.triggerAttackRelease(scene === 'reveal' ? 'F1' : 'C1', '8n', time);
      if (!quietLanding && !breakLanding && section !== 0 && section !== 3 && pattern.snare[index]) snare.triggerAttackRelease('16n', time);
      if (sceneName === 'landing' && section === 4 && index % 2 === 1) snare.triggerAttackRelease('32n', time);
      if (section === 2 || section === 4 || (section === 1 && pattern.hat[index]) || (section === 0 && index % 2 === 0)) {
        hat.triggerAttackRelease('32n', time);
      }
    }, [0, 1, 2, 3, 4, 5, 6, 7], '8n');
    const sectionSeq = new Tone.Sequence((time, nextSection) => {
      section = nextSection;
      const isDrop = nextSection === 2;
      const isRedrop = nextSection === 4;
      const isBreak = nextSection === 3;
      const isOutro = nextSection === 5;
      bass.volume.rampTo(sceneName === 'landing' ? (isOutro ? -18 : isBreak ? -13 : isDrop || isRedrop ? -6 : -8) : scene === 'lobby' ? (isBreak ? -16 : isDrop ? -10 : -12) : isBreak ? -16 : isDrop ? -8 : -10, 0.2, time);
      chord.volume.rampTo(scene === 'lobby' ? (isBreak ? -23 : -19) : isBreak ? -16 : -18, 0.2, time);
      lead.volume.rampTo(sceneName === 'landing' ? (isOutro ? -20 : isDrop || isRedrop ? -8 : -11) : scene === 'lobby' ? (isDrop ? -13 : -15) : isDrop ? -10 : -14, 0.2, time);
      kick.volume.rampTo(sceneName === 'landing' ? (isOutro ? -28 : isBreak ? -18 : isDrop || isRedrop ? -8 : -11) : scene === 'lobby' ? (isBreak ? -19 : -13) : isBreak ? -24 : -11, 0.2, time);
      hat.volume.rampTo(sceneName === 'landing' ? (isOutro ? -36 : isDrop || isRedrop ? -23 : -28) : scene === 'lobby' ? (isDrop ? -24 : -27) : isDrop ? -22 : -25, 0.2, time);
      if (sceneName === 'landing') {
        if (riser && (isDrop || isRedrop || isBreak || isOutro)) riser.triggerAttackRelease(isDrop || isRedrop ? '8n' : '16n', time);
        if (wobble) wobble.volume.rampTo(isDrop ? -9 : isRedrop ? -7 : -19, 0.2, time);
        if (arpeggio) arpeggio.volume.rampTo(isDrop || isRedrop ? -13 : isBreak ? -20 : -17, 0.2, time);
      }
    }, sceneName === 'landing' ? [0, 1, 2, 3, 1, 4, 5, 0] : [0, 1, 1, 2, 2, 3, 1, 2], '2m');

    bassSeq.start(0);
    chordSeq.start(0);
    leadSeq.start('0:0:2');
    landingWobbleSeq.start(0);
    landingArpSeq.start('0:0:1');
    drumSeq.start(0);
    sectionSeq.start(0);
    Tone.Transport.start('+0.05');

    this.toneDisposables = [bass, chord, lead, kick, snare, hat, ...landingNodes, bassSeq, chordSeq, leadSeq, landingWobbleSeq, landingArpSeq, drumSeq, sectionSeq];
  }

  private startLandingSong() {
    if (!this.musicVolume) return;

    Tone.Transport.bpm.value = 128;
    Tone.Transport.swing = 0.02;
    Tone.Transport.swingSubdivision = '16n';

    type LandingSection = 'intro' | 'build' | 'drop' | 'void' | 'redrop' | 'outro';
    const arrangement: LandingSection[] = [
      'intro', 'intro', 'intro', 'intro', 'intro', 'intro', 'intro', 'intro',
      'build', 'build', 'build', 'build', 'build', 'build', 'build', 'build',
      'drop', 'drop', 'drop', 'drop', 'drop', 'drop', 'drop', 'drop',
      'drop', 'drop', 'drop', 'drop',
      'void', 'void', 'void', 'void', 'void', 'void', 'void', 'void',
      'build', 'build', 'build', 'build', 'build', 'build', 'build', 'build',
      'redrop', 'redrop', 'redrop', 'redrop', 'redrop', 'redrop', 'redrop', 'redrop',
      'redrop', 'redrop', 'redrop', 'redrop',
      'outro', 'outro', 'outro', 'outro', 'outro', 'outro', 'outro', 'outro',
    ];
    let bar = 0;
    let section: LandingSection = arrangement[0];

    const padVerb = new Tone.Reverb({ decay: 3.8, wet: 0.38 }).connect(this.musicVolume);
    const pad = new Tone.PolySynth(Tone.AMSynth, {
      oscillator: { type: 'sine' },
      harmonicity: 1.45,
      envelope: { attack: 0.7, decay: 0.4, sustain: 0.45, release: 2.2 },
      modulationEnvelope: { attack: 0.3, decay: 0.5, sustain: 0.15, release: 1.2 },
    }).connect(padVerb);
    pad.volume.value = -18;

    const sub = new Tone.MonoSynth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.01, decay: 0.18, sustain: 0.36, release: 0.18 },
      filterEnvelope: { attack: 0.01, decay: 0.16, sustain: 0.25, release: 0.12, baseFrequency: 65, octaves: 1.5 },
    }).connect(this.musicVolume);
    sub.volume.value = -10;

    const growlFilter = new Tone.AutoFilter({
      frequency: '8n',
      baseFrequency: 70,
      octaves: 4.8,
      depth: 0.95,
      wet: 0.9,
    }).connect(this.musicVolume).start();
    const growlShape = new Tone.WaveShaper((value) => Math.tanh(value * 3.2), 256).connect(growlFilter);
    const growl = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.002, decay: 0.11, sustain: 0.42, release: 0.035 },
      filterEnvelope: { attack: 0.003, decay: 0.08, sustain: 0.22, release: 0.05, baseFrequency: 55, octaves: 4.5 },
    }).connect(growlShape);
    growl.volume.value = -18;

    const motifDelay = new Tone.PingPongDelay('8n', 0.24).connect(this.musicVolume);
    const motif = new Tone.FMSynth({
      harmonicity: 2.01,
      modulationIndex: 10,
      envelope: { attack: 0.002, decay: 0.09, sustain: 0.04, release: 0.18 },
      modulationEnvelope: { attack: 0.01, decay: 0.08, sustain: 0.02, release: 0.12 },
    }).connect(motifDelay);
    motif.volume.value = -17;

    const stab = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'fatsawtooth', count: 2, spread: 18 },
      envelope: { attack: 0.004, decay: 0.16, sustain: 0.08, release: 0.18 },
    }).connect(this.musicVolume);
    stab.volume.value = -18;

    const kick = new Tone.MembraneSynth({
      pitchDecay: 0.028,
      octaves: 6,
      envelope: { attack: 0.001, decay: 0.32, sustain: 0, release: 0.04 },
    }).connect(this.musicVolume);
    kick.volume.value = -8;

    const snare = new Tone.NoiseSynth({
      noise: { type: 'white' },
      envelope: { attack: 0.001, decay: 0.11, sustain: 0, release: 0.04 },
    }).connect(this.musicVolume);
    snare.volume.value = -17;

    const tick = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.025, release: 0.01 },
      harmonicity: 4.4,
      modulationIndex: 14,
      resonance: 2600,
    }).connect(this.musicVolume);
    tick.volume.value = -30;

    const impact = new Tone.NoiseSynth({
      noise: { type: 'brown' },
      envelope: { attack: 0.03, decay: 0.42, sustain: 0, release: 0.08 },
    }).connect(this.musicVolume);
    impact.volume.value = -24;

    const padChords: Record<LandingSection, string[][]> = {
      intro: [['F2', 'C3', 'Gb3'], ['Db2', 'Ab2', 'F3']],
      build: [['F2', 'C3', 'Gb3'], ['Eb2', 'Bb2', 'G3'], ['Db2', 'Ab2', 'F3'], ['C2', 'G2', 'Eb3']],
      drop: [['F2', 'C3', 'Gb3'], ['Db2', 'Ab2', 'F3']],
      void: [['Bb1', 'F2', 'C3'], ['Db2', 'Ab2', 'E3']],
      redrop: [['F2', 'C3', 'Ab3'], ['Gb2', 'Db3', 'A3']],
      outro: [['F2', 'C3', 'Gb3'], ['C2', 'G2', 'Eb3']],
    };
    const subLines: Record<LandingSection, string[]> = {
      intro: ['F1', 'F1', 'C1', 'F1'],
      build: ['F1', 'C1', 'Db1', 'Eb1'],
      drop: ['F1', 'F1', 'Gb1', 'F1', 'C1', 'Db1', 'F1', 'Eb1'],
      void: ['Bb0', 'C1', 'Db1', 'C1'],
      redrop: ['F1', 'C1', 'F1', 'Gb1', 'Db1', 'C1', 'Bb0', 'F1'],
      outro: ['F1', 'C1', 'F1', 'C1'],
    };
    const motifLines: Record<LandingSection, Array<string | null>> = {
      intro: ['F4', null, null, 'C5', null, 'Gb4', null, null],
      build: ['F4', 'Ab4', null, 'C5', 'Gb4', null, 'C5', null],
      drop: ['C5', 'F5', null, 'Gb5', 'C6', null, 'Ab5', 'F5'],
      void: ['Db5', null, null, 'C5', null, 'Ab4', null, null],
      redrop: ['F5', 'C6', 'Gb5', null, 'Ab5', 'Db6', 'C6', 'Gb5'],
      outro: ['F4', null, null, null, 'C4', null, null, null],
    };

    const barLoop = new Tone.Loop((time) => {
      section = arrangement[bar % arrangement.length];
      const isDrop = section === 'drop' || section === 'redrop';
      const isVoid = section === 'void';
      const isOutro = section === 'outro';
      pad.volume.rampTo(isDrop ? -21 : isVoid ? -15 : -18, 0.25, time);
      sub.volume.rampTo(isOutro ? -18 : isVoid ? -14 : isDrop ? -8 : -11, 0.25, time);
      growl.volume.rampTo(isDrop ? (section === 'redrop' ? -7 : -9) : -22, 0.25, time);
      motif.volume.rampTo(isOutro ? -24 : isDrop ? -13 : -17, 0.25, time);
      stab.volume.rampTo(isDrop ? -13 : -20, 0.25, time);
      tick.volume.rampTo(isDrop ? -24 : section === 'build' ? -28 : -34, 0.25, time);
      if (bar % 8 === 0 || isVoid || isOutro) impact.triggerAttackRelease(isDrop ? '8n' : '16n', time);
      bar += 1;
    }, '1m').start(0);

    const padSeq = new Tone.Sequence((time, index) => {
      const chords = padChords[section];
      pad.triggerAttackRelease(chords[index % chords.length], section === 'void' ? '1m' : '2n', time);
    }, [0, 1, 2, 3], '2n').start(0);

    const subSeq = new Tone.Sequence((time, index) => {
      const notes = subLines[section];
      const duration = section === 'drop' || section === 'redrop' ? '8n' : '4n';
      sub.triggerAttackRelease(notes[index % notes.length], duration, time);
    }, [0, 1, 2, 3, 4, 5, 6, 7], '4n').start(0);

    const growlSeq = new Tone.Sequence((time, index) => {
      if (section !== 'drop' && section !== 'redrop') return;
      if (section === 'drop' && index % 2 === 1) return;
      if (section === 'redrop' && ![0, 1, 3, 4, 6].includes(index)) return;
      const notes = subLines[section];
      growl.triggerAttackRelease(notes[index % notes.length], '8n', time);
    }, [0, 1, 2, 3, 4, 5, 6, 7], '8n').start(0);

    const motifSeq = new Tone.Sequence((time, index) => {
      const notes = motifLines[section];
      const note = notes[index % notes.length];
      if (!note) return;
      motif.triggerAttackRelease(note, section === 'void' ? '8n' : '16n', time);
    }, [0, 1, 2, 3, 4, 5, 6, 7], '8n').start('0:0:2');

    const stabSeq = new Tone.Sequence((time, index) => {
      if (section !== 'drop' && section !== 'redrop') return;
      const chords = padChords[section];
      if (index === 0 || index === 3 || index === 6) stab.triggerAttackRelease(chords[index % chords.length], '16n', time);
    }, [0, 1, 2, 3, 4, 5, 6, 7], '8n').start(0);

    const drumSeq = new Tone.Sequence((time, index) => {
      const isDrop = section === 'drop' || section === 'redrop';
      const isBuild = section === 'build';
      const isIntro = section === 'intro';
      const isVoid = section === 'void';
      const isOutro = section === 'outro';
      if (!isVoid && !isOutro && (index === 0 || (section === 'drop' && index === 4) || (section === 'redrop' && (index === 4 || index === 7)) || (isBuild && index === 4))) {
        kick.triggerAttackRelease('C1', '8n', time);
      }
      if (!isIntro && !isVoid && !isOutro && (index === 2 || index === 6)) {
        snare.triggerAttackRelease('16n', time);
      }
      if ((isDrop && index % 2 === 0) || (isBuild && index % 2 === 0) || (isIntro && index === 4)) {
        tick.triggerAttackRelease('32n', time);
      }
    }, [0, 1, 2, 3, 4, 5, 6, 7], '8n').start(0);

    Tone.Transport.start('+0.05');
    this.toneDisposables = [
      padVerb, pad, sub, growlFilter, growlShape, growl, motifDelay, motif, stab,
      kick, snare, tick, impact, barLoop, padSeq, subSeq, growlSeq, motifSeq, stabSeq, drumSeq,
    ];
  }

  private tone(freq: number, duration: number, gainValue: number, delay = 0, type: OscillatorType = 'sine', endFreq?: number) {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainValue, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(duration: number, gainValue: number) {
    if (!this.ctx || !this.sfxGain) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
    const src = this.ctx.createBufferSource();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    src.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    gain.gain.value = gainValue;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.start();
  }

  private ensureToneOutput() {
    if (this.musicVolume) return;
    this.musicVolume = new Tone.Volume(-12).toDestination();
    this.applyPrefs();
  }

  private applyPrefs() {
    if (!this.masterGain || !this.musicGain || !this.sfxGain) return;
    const volume = this.prefs.enabled ? Math.min(1.35, this.prefs.volume * 1.25) : 0;
    this.masterGain.gain.value = volume;
    this.musicGain.gain.value = this.prefs.music ? 1 : 0;
    this.sfxGain.gain.value = this.prefs.sfx ? 1 : 0;
    if (this.musicVolume) {
      const musicVolume = this.prefs.enabled && this.prefs.music ? Math.max(0.001, this.prefs.volume) : 0.001;
      this.musicVolume.volume.value = Tone.gainToDb(musicVolume * 0.45);
    }
    this.emit();
  }

  private loadPrefs(): AudioPrefs {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
      const migrated = parsed.version !== DEFAULT_PREFS.version;
      return {
        ...DEFAULT_PREFS,
        ...parsed,
        volume: migrated ? Math.max(parsed.volume ?? DEFAULT_PREFS.volume, DEFAULT_PREFS.volume) : (parsed.volume ?? DEFAULT_PREFS.volume),
        version: DEFAULT_PREFS.version,
      };
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  private persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
    this.emit();
  }

  private emit() {
    const prefs = this.getPrefs();
    for (const listener of this.listeners) listener(prefs);
  }
}

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

export const audioService = new AudioService();
export type { AudioPrefs, AudioScene, SfxName };
