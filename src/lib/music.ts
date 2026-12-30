"use client";

import { useEffect, useState } from "react";
import { defaultTrackUrls, sceneTrackUrls } from "@/lib/story-content";

export type MusicSnapshot = {
  playing: boolean;
  source: "synth" | "file" | null;
};

type Listener = (snapshot: MusicSnapshot) => void;

const BEAT = 0.42;
const LOOP_BEATS = 25.5;

const N = {
  D4: 293.66,
  E4: 329.63,
  Fs4: 369.99,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
} as const;

type Voice = [freq: number, beat: number, beats: number];

// «С днём рождения» в переложении для музыкальной шкатулки
const MELODY: Voice[] = [
  [N.D4, 0, 0.5], [N.D4, 0.5, 0.5], [N.E4, 1, 1], [N.D4, 2, 1], [N.G4, 3, 1], [N.Fs4, 4, 2],
  [N.D4, 6, 0.5], [N.D4, 6.5, 0.5], [N.E4, 7, 1], [N.D4, 8, 1], [N.A4, 9, 1], [N.G4, 10, 2],
  [N.D4, 12, 0.5], [N.D4, 12.5, 0.5], [N.D5, 13, 1], [N.B4, 14, 1], [N.G4, 15, 1], [N.Fs4, 16, 1], [N.E4, 17, 2],
  [N.C5, 19, 0.5], [N.C5, 19.5, 0.5], [N.B4, 20, 1], [N.G4, 21, 1], [N.A4, 22, 1], [N.G4, 23, 2],
];

/** Сколько не спрашиваем адрес, ответивший ошибкой (файл могли добавить только что). */
const DEAD_TTL_MS = 30_000;
/** Сколько ждём первого отклика аудиофайла. */
const PROBE_TIMEOUT_MS = 2500;

type PlayResult = "ok" | "blocked" | "failed";

class MusicEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  // отдельная шина синтезатора: её можно оборвать, не трогая звуки эффектов
  private synthBus: GainNode | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private audio: HTMLAudioElement | null = null;
  private sceneId: string | null = null;
  private sceneTimer: ReturnType<typeof setTimeout> | null = null;
  // wantPlay — чего хочет слушатель; state.playing — что реально звучит
  private wantPlay = false;
  private resolving = false;
  private dirty = false;
  private retryArmed = false;
  // адреса, недавно ответившие ошибкой, — ненадолго пропускаем
  private deadUrls = new Map<string, number>();
  private listeners = new Set<Listener>();
  private state: MusicSnapshot = { playing: false, source: null };

  snap(): MusicSnapshot {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<MusicSnapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l(this.state));
  }

  toggle() {
    if (this.wantPlay) this.stop();
    else void this.start();
  }

  /** Сцена выбирает мелодию: media/<сцена>.*, затем общая media/music.*. */
  setScene(id: string | null) {
    if (this.sceneId === id) return;
    this.sceneId = id;
    if (this.sceneTimer) {
      clearTimeout(this.sceneTimer);
      this.sceneTimer = null;
    }
    if (!this.wantPlay) return; // выбор произойдёт при запуске музыки
    // при быстрой прокрутке не ищем трек для каждой промежуточной сцены
    this.sceneTimer = setTimeout(() => {
      this.sceneTimer = null;
      void this.syncTrack();
    }, 260);
  }

  async start() {
    if (this.wantPlay) return;
    this.wantPlay = true;
    await this.syncTrack();
  }

  stop() {
    this.wantPlay = false;
    if (this.sceneTimer) {
      clearTimeout(this.sceneTimer);
      this.sceneTimer = null;
    }
    if (this.audio) this.audio.pause();
    this.hushSynth();
    if (this.ctx) void this.ctx.suspend();
    this.emit({ playing: false, source: null });
  }

  /**
   * Единственное место, которое заводит и переключает треки: доводит звучание
   * до желаемого (wantPlay + текущая сцена). Благодаря этому «запустить»
   * и «сменить сцену» не сбивают друг друга, и сцена не теряется, даже если
   * её сменили, пока файл ещё искался.
   */
  private async syncTrack() {
    if (this.resolving) {
      this.dirty = true; // передумали, пока искали, — пересчитаем следом
      return;
    }
    this.resolving = true;
    try {
      // true — цель достигнута (или музыка остановлена), false — пересчитать заново
      const settle = async (el: HTMLAudioElement, urls: string[]): Promise<boolean> => {
        const r = await this.resume(el, urls);
        if (!this.wantPlay || r === "blocked") return true;
        if (r === "ok") return !this.dirty;
        return false;
      };

      for (;;) {
        if (!this.wantPlay) return;
        this.dirty = false;
        const own = sceneTrackUrls(this.sceneId);
        const fallback = defaultTrackUrls();
        const cur = this.audio;
        const synthOn = this.state.playing && this.state.source === "synth";

        // нужный трек уже загружен — продолжаем играть его
        if (cur && own.length > 0 && this.hasTrack(cur.src, own)) {
          if (await settle(cur, own)) return;
          continue;
        }
        if (synthOn && own.length === 0) return; // шкатулка уже играет
        if (cur && own.length === 0 && this.hasTrack(cur.src, fallback)) {
          if (await settle(cur, fallback)) return;
          continue;
        }

        let group = own;
        let el = own.length > 0 ? await this.probeFiles(own) : null;
        if (this.dirty) {
          el?.pause();
          continue;
        }
        if (!this.wantPlay) {
          el?.pause();
          return;
        }

        if (!el) {
          if (cur && this.hasTrack(cur.src, fallback)) {
            if (await settle(cur, fallback)) return;
            continue;
          }
          group = fallback;
          el = await this.probeFiles(fallback);
          if (this.dirty) {
            el?.pause();
            continue;
          }
          if (!this.wantPlay) {
            el?.pause();
            return;
          }
        }

        if (el) {
          const r = await this.playNow(el, synthOn, group);
          if (!this.wantPlay || r === "blocked") return;
          if (r === "ok") {
            if (this.dirty) continue;
            return;
          }
          continue; // этот файл не заиграл — пробуем следующий
        }

        // ни своего, ни общего файла нет — играет встроенная шкатулка
        if (synthOn) return;
        this.audio?.pause();
        this.audio = null;
        this.startSynth();
        return;
      }
    } finally {
      this.resolving = false;
      if (this.dirty && this.wantPlay) void this.syncTrack();
    }
  }

  private async resume(el: HTMLAudioElement, urls: string[]): Promise<PlayResult> {
    if (!el.paused) {
      this.emit({ playing: true, source: "file" });
      return "ok";
    }
    try {
      await el.play();
    } catch (err) {
      el.pause();
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.wantPlay = false;
        this.emit({ playing: false, source: null });
        this.armGestureRetry();
        return "blocked";
      }
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        for (const u of urls) this.deadUrls.set(u, Date.now());
      }
      return "failed";
    }
    if (!this.wantPlay) {
      el.pause();
      this.emit({ playing: false, source: null });
      return "blocked";
    }
    this.emit({ playing: true, source: "file" });
    return "ok";
  }

  private async playNow(
    el: HTMLAudioElement,
    wasSynth: boolean,
    urls: string[]
  ): Promise<PlayResult> {
    const old = this.audio;
    this.audio = el;
    try {
      await el.play();
    } catch (err) {
      if (this.audio === el) this.audio = old;
      el.pause();
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.wantPlay = false;
        this.emit({ playing: false, source: null });
        this.armGestureRetry();
        return "blocked";
      }
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        for (const u of urls) this.deadUrls.set(u, Date.now());
      }
      return "failed";
    }
    if (!this.wantPlay) {
      el.pause();
      if (this.audio === el) this.audio = old;
      this.emit({ playing: false, source: null });
      return "blocked";
    }
    // новое уже звучит — теперь можно заглушить предыдущее
    if (wasSynth) this.hushSynth();
    if (old && old !== el) old.pause();
    this.emit({ playing: true, source: "file" });
    return "ok";
  }

  /** Браузер отказал в звуке без активного жеста — повторим на первом же касании. */
  private armGestureRetry() {
    if (this.retryArmed || typeof window === "undefined") return;
    this.retryArmed = true;
    const types = ["pointerdown", "keydown", "touchstart", "wheel"] as const;
    const kick = (e: Event) => {
      // на кнопках музыку заводит их собственный клик — не стартуем дважды
      const el = e.target as HTMLElement | null;
      if (el && typeof el.closest === "function" && el.closest("button,a")) return;
      for (const type of types) window.removeEventListener(type, kick);
      this.retryArmed = false;
      if (!this.wantPlay) void this.start();
    };
    for (const type of types) window.addEventListener(type, kick, { passive: true });
  }

  private hasTrack(src: string, urls: string[]): boolean {
    try {
      return urls.includes(new URL(src, window.location.href).pathname);
    } catch {
      return false;
    }
  }

  private isDead(url: string): boolean {
    const t = this.deadUrls.get(url);
    if (t === undefined) return false;
    if (Date.now() - t > DEAD_TTL_MS) {
      this.deadUrls.delete(url);
      return false;
    }
    return true;
  }

  /** Глушим синтезатор вместе с уже запланированными нотами. */
  private hushSynth() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.synthBus) {
      this.synthBus.disconnect();
      this.synthBus = null;
    }
  }

  private probeOne(url: string): Promise<HTMLAudioElement | null> {
    return new Promise((resolve) => {
      const el = new Audio();
      el.preload = "auto";
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        el.removeEventListener("canplay", onOk);
        el.removeEventListener("error", onErr);
        if (ok) {
          el.loop = true;
          resolve(el);
        } else {
          el.removeAttribute("src");
          resolve(null);
        }
      };
      const onOk = () => finish(true);
      const onErr = () => {
        this.deadUrls.set(url, Date.now());
        finish(false);
      };
      const timer = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
      el.addEventListener("canplay", onOk, { once: true });
      el.addEventListener("error", onErr, { once: true });
      el.src = url;
      el.load();
    });
  }

  /** Проверяем всех кандидатов сразу; выигрывает тот, кто ответил первым. */
  private async probeFiles(urls: string[]): Promise<HTMLAudioElement | null> {
    const fresh = urls.filter((u) => !this.isDead(u));
    if (fresh.length === 0) return null;
    try {
      return await Promise.any(
        fresh.map((url) =>
          this.probeOne(url).then((el) => {
            if (!el) throw new Error("файла нет");
            return el;
          })
        )
      );
    } catch {
      return null;
    }
  }

  private startSynth() {
    const ctx = this.ensureCtx();
    void ctx.resume();
    this.schedulePass(ctx.currentTime + 0.08);
    this.emit({ playing: true, source: "synth" });
  }

  private schedulePass(t0: number) {
    if (!this.ctx || !this.synthBus) return;
    for (const [freq, beat, len] of MELODY) {
      this.bell(freq, t0 + beat * BEAT, len * BEAT);
    }
    this.timer = setTimeout(() => {
      if (this.ctx && this.state.playing && this.state.source === "synth") {
        this.schedulePass(t0 + LOOP_BEATS * BEAT);
      }
    }, (LOOP_BEATS * BEAT - 0.4) * 1000);
  }

  private bell(freq: number, t: number, dur: number, dest: GainNode | null = null) {
    const ctx = this.ctx;
    const out = dest ?? this.synthBus;
    if (!ctx || !out) return;
    const g = ctx.createGain();
    g.connect(out);
    const end = t + Math.max(dur * 1.5, 1.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, end);

    const o1 = ctx.createOscillator();
    o1.type = "sine";
    o1.frequency.value = freq;
    o1.connect(g);
    o1.start(t);
    o1.stop(end + 0.05);

    // колокольные обертоны — тембр музыкальной шкатулки
    const partial = (mult: number, vol: number) => {
      const pg = ctx.createGain();
      pg.gain.value = vol;
      pg.connect(g);
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = freq * mult;
      o.connect(pg);
      o.start(t);
      o.stop(t + 0.5);
    };
    partial(3.36, 0.14);
    partial(5.4, 0.05);
  }

  puff() {
    const ctx = this.ensureCtx();
    void ctx.resume();
    const master = this.master;
    if (!master) return;
    const t = ctx.currentTime;
    const dur = 0.3;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 850;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(t);
  }

  chime(freq = 880) {
    const ctx = this.ensureCtx();
    void ctx.resume();
    // одиночный «звон» — эффект, а не мелодия: идёт мимо шины синтезатора
    this.bell(freq, ctx.currentTime + 0.01, 0.6, this.master);
  }

  private ensureCtx(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    const ctx = this.ctx;
    let master = this.master;
    if (!master) {
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      this.master = master;
    }
    if (!this.synthBus) {
      const bus = ctx.createGain();
      bus.gain.value = 0.9;
      bus.connect(master);
      this.synthBus = bus;
    }
    return ctx;
  }
}

export const music = new MusicEngine();

export function useMusic(): MusicSnapshot & { toggle: () => void } {
  const [snap, setSnap] = useState<MusicSnapshot>(() => music.snap());
  useEffect(() => music.subscribe(setSnap), []);
  return { ...snap, toggle: () => music.toggle() };
}
