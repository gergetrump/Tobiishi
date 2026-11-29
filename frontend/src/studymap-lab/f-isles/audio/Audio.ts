import type { Ctx } from "../context";

/* Tunables */
const SOUND_DIR = "/studymap-lab/f/sounds/";
const MUSIC_DIR = "/studymap-lab/f/music/";
const FADE_S = 15; // crossfade between day / night layers
const MUTE_FADE_S = 0.25;
const MUSIC_VOLUME = 0.2;
const MUSIC_PAUSE_MS = 3000;
const STORAGE_KEY = "studymap-f-muted";

type LayerName = "waves" | "wind" | "birds" | "crickets" | "owl";
interface Layer {
  file: string;
  /** Gain when fully on. */
  volume: number;
  loop: boolean;
  /** One-shot layers play at a random gap in this range of seconds while audible. */
  gap?: [number, number];
}
const LAYERS: Record<LayerName, Layer> = {
  waves: { file: "waves.mp3", volume: 0.3, loop: true },
  wind: { file: "wind.mp3", volume: 0.12, loop: true },
  birds: { file: "birds.mp3", volume: 0.35, loop: false, gap: [5, 14] },
  crickets: { file: "crickets.mp3", volume: 0.2, loop: true },
  owl: { file: "owl.mp3", volume: 0.3, loop: false, gap: [12, 30] },
};

interface Track { title: string; file: string }

/**
 * Ambient sound and music with plain WebAudio. Browsers block audio before a gesture, so the AudioContext is
 * created on the first pointerdown / keydown / touchend and nothing plays (or throws) before that.
 * Missing sound files or an empty / missing playlist are skipped silently.
 */
export class AudioSystem {
  muted = false;

  private ac: AudioContext | null = null;
  private master: GainNode | null = null;
  private gains = new Map<LayerName, GainNode>();
  private buffers = new Map<LayerName, AudioBuffer>();
  private night = false;
  private deepNight = false;
  private nowPlaying: ((title: string) => void)[] = [];
  private playlist: Track[] = [];
  private musicIndex = 0;
  private timers = new Set<number>();
  private musicEl: HTMLAudioElement | null = null;
  private destroyed = false;

  /** Stop everything and release the audio context and the window listeners. */
  destroy() {
    this.destroyed = true;
    this.removeListeners();
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.musicEl?.pause();
    this.musicEl = null;
    void this.ac?.close().catch(() => {});
    this.ac = null;
    this.master = null;
  }

  constructor(ctx: Ctx) {
    try { this.muted = localStorage.getItem(STORAGE_KEY) === "1"; } catch { /* storage unavailable */ }

    const p = ctx.dayCycles.progress;
    this.night = p > 0.25 && p < 0.7;
    this.deepNight = p > 0.35 && p < 0.6;
    ctx.dayCycles.events.on("night", (inside: boolean) => { this.night = inside; this.applyLayerTargets(FADE_S); });
    ctx.dayCycles.events.on("deepNight", (inside: boolean) => { this.deepNight = inside; this.applyLayerTargets(FADE_S); });

    for (const name of ["pointerdown", "keydown", "touchend", "wheel"]) window.addEventListener(name, this.unlock, { passive: true });
  }

  onNowPlaying(cb: (title: string) => void) {
    this.nowPlaying.push(cb);
  }

  setMuted(b: boolean) {
    this.muted = b;
    try { localStorage.setItem(STORAGE_KEY, b ? "1" : "0"); } catch { /* ignore */ }
    this.applyMute();
  }

  toggleMuted() {
    this.setMuted(!this.muted);
  }

  /**
   * Interface sounds. "hover" (a level opens) and "conceal" (it closes) are the paper rustles from Bruno Simon's
   * folio (MIT repo), "select" is a short synthesised two-note chime. Silent when muted or before the first gesture.
   */
  playUi(kind: "hover" | "conceal" | "select") {
    const { ac, master } = this;
    if (!ac || !master || this.muted || ac.state !== "running") return;
    if (kind === "hover") { this.playFile("paper-reveal.mp3", 0.45); return; }
    if (kind === "conceal") { this.playFile("paper-conceal.mp3", 0.4); return; }
    const t0 = ac.currentTime;
    const tone = (freq: number, start: number, len: number, peak: number) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = "triangle";
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t0 + start);
      g.gain.exponentialRampToValueAtTime(peak, t0 + start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + start + len);
      o.connect(g).connect(master);
      o.start(t0 + start);
      o.stop(t0 + start + len + 0.02);
    };
    tone(392, 0, 0.16, 0.07);
    tone(587, 0.07, 0.22, 0.06);
  }

  private fileBuffers = new Map<string, Promise<AudioBuffer | null>>();

  private loadFile(name: string) {
    const { ac } = this;
    let p = this.fileBuffers.get(name);
    if (!p && ac) {
      p = fetch(SOUND_DIR + name)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? ac.decodeAudioData(b) : null))
        .catch(() => null);
      this.fileBuffers.set(name, p);
    }
    return p ?? Promise.resolve(null);
  }

  private playFile(name: string, volume: number) {
    void this.loadFile(name).then((buf) => {
      const { ac, master } = this;
      if (!buf || !ac || !master || this.muted || ac.state !== "running") return;
      const src = ac.createBufferSource(), g = ac.createGain();
      src.buffer = buf;
      g.gain.value = volume;
      src.connect(g).connect(master);
      src.start();
    });
  }

  // ---- start-up on first gesture ----

  private unlock = (e: Event) => {
    // A wheel is not a real user activation: it only helps resume an existing context
    if (this.destroyed) return;
    if (!this.ac && e.type !== "wheel") this.start();
    if (!this.ac) return;
    this.ac.resume().catch(() => {});
    if (this.ac.state === "running") this.removeListeners();
  };

  private removeListeners() {
    for (const name of ["pointerdown", "keydown", "touchend", "wheel"]) window.removeEventListener(name, this.unlock);
  }

  private start() {
    const Ac = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!Ac) { this.removeListeners(); return; }
    try {
      this.ac = new Ac() as AudioContext;
    } catch { this.removeListeners(); return; }
    const ac = this.ac;
    this.master = ac.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(ac.destination);
    ac.addEventListener("statechange", () => { if (ac.state === "running") this.removeListeners(); });

    for (const name of Object.keys(LAYERS) as LayerName[]) {
      const g = ac.createGain();
      g.gain.value = 0;
      g.connect(this.master);
      this.gains.set(name, g);
      void this.loadLayer(name);
    }
    void this.loadPlaylist();
    void this.loadFile("paper-reveal.mp3");
    void this.loadFile("paper-conceal.mp3");
  }

  // ---- ambient layers ----

  /** Fetch a file only if it really is audio (a dev server answers a missing file with index.html). */
  private async fetchAudio(url: string): Promise<Response | null> {
    try {
      const res = await fetch(url);
      if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("audio")) return null;
      return res;
    } catch { return null; }
  }

  private async loadLayer(name: LayerName) {
    const res = await this.fetchAudio(SOUND_DIR + LAYERS[name].file);
    if (!res || !this.ac) return;
    try {
      this.buffers.set(name, await this.ac.decodeAudioData(await res.arrayBuffer()));
    } catch { return; }
    if (LAYERS[name].loop) this.playBuffer(name, true);
    else this.scheduleOneShot(name);
    this.applyLayerTargets(0, name);
  }

  private playBuffer(name: LayerName, loop: boolean) {
    const buffer = this.buffers.get(name);
    if (!this.ac || !buffer) return;
    const src = this.ac.createBufferSource();
    src.buffer = buffer;
    src.loop = loop;
    src.connect(this.gains.get(name)!);
    src.start();
  }

  private scheduleOneShot(name: LayerName) {
    const [lo, hi] = LAYERS[name].gap!;
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (this.layerTarget(name) > 0.05) this.playBuffer(name, false);
      this.scheduleOneShot(name);
    }, (lo + Math.random() * (hi - lo)) * 1000);
    this.timers.add(id);
  }

  /** 1 when the layer should be audible, else 0. Waves and wind always play. */
  private layerTarget(name: LayerName) {
    switch (name) {
      case "birds": return this.night ? 0 : 1;
      case "crickets": return this.night && !this.deepNight ? 1 : 0;
      case "owl": return this.deepNight ? 1 : 0;
      default: return 1;
    }
  }

  private applyLayerTargets(seconds: number, only?: LayerName) {
    if (!this.ac) return;
    const now = this.ac.currentTime;
    this.gains.forEach((g, name) => {
      if (only && name !== only) return;
      const target = this.layerTarget(name) * LAYERS[name].volume;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      if (seconds > 0) g.gain.linearRampToValueAtTime(target, now + seconds);
      else g.gain.setValueAtTime(target, now);
    });
  }

  private applyMute() {
    if (!this.ac || !this.master) return;
    const now = this.ac.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 1, now + MUTE_FADE_S);
  }

  // ---- music ----

  private async loadPlaylist() {
    try {
      const res = await fetch(MUSIC_DIR + "playlist.json");
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return;
      const list = await res.json();
      if (!Array.isArray(list)) return;
      this.playlist = list.filter((t) => t && typeof t.title === "string" && typeof t.file === "string");
    } catch { return; }
    if (!this.playlist.length) return;
    this.musicIndex = Math.floor(Date.now() / 180000) % this.playlist.length;
    this.playTrack();
  }

  private playTrack() {
    if (this.destroyed || !this.ac || !this.master || !this.playlist.length) return;
    const track = this.playlist[this.musicIndex];
    const el = this.musicEl = new Audio(MUSIC_DIR + track.file);
    el.volume = MUSIC_VOLUME;
    this.ac.createMediaElementSource(el).connect(this.master);
    el.addEventListener("ended", () => {
      const id = window.setTimeout(() => {
        this.timers.delete(id);
        this.musicIndex = (this.musicIndex + 1) % this.playlist.length;
        this.playTrack();
      }, MUSIC_PAUSE_MS);
      this.timers.add(id);
    });
    el.play().then(() => this.nowPlaying.forEach((cb) => cb(track.title))).catch(() => {});
  }
}
