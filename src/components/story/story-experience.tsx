"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactElement, ReactNode } from "react";
import {
  Camera,
  Cat,
  ChevronDown,
  ChevronUp,
  Heart,
  Mic,
  MoonStar,
  Music2,
  Smile,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { music, useMusic } from "@/lib/music";
import { photoCandidates, story, videoCandidates } from "@/lib/story-content";
import {
  NIGHT_THEME,
  imgFilter,
  imgShadow,
  styleVars,
} from "@/lib/story-styles";
import {
  Chip,
  SceneFrame,
  SoftButton,
  clamp01,
  layerStyle,
  revealStyle,
  sceneCard,
  type SceneProps,
} from "./bits";

type ViewProps = SceneProps & {
  near: boolean;
};

/** Порядок и названия глав — они же подписи навигации справа. */
const SCENES: { id: string; label: string }[] = [
  { id: "cover", label: "Начало" },
  { id: "birth", label: "Рождение" },
  { id: "childhood", label: "Детство" },
  { id: "quote", label: "Слова" },
  { id: "friends", label: "Друзья" },
  { id: "music", label: "Шкатулка" },
  { id: "stars", label: "Желания" },
  { id: "cinema", label: "Кино" },
  { id: "polaroids", label: "Воспоминания" },
  { id: "dreams", label: "Мечты" },
  { id: "letter", label: "Письмо" },
  { id: "cake", label: "Свечи" },
  { id: "finale", label: "Финал" },
];

const COUNT = SCENES.length;

/* ---------- детерминированный декор (одинаковый на сервере и клиенте) ---------- */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const STARS = (() => {
  const rnd = mulberry32(13);
  return Array.from({ length: 70 }, () => ({
    left: rnd() * 100,
    top: rnd() * 100,
    size: 1 + rnd() * 2.2,
    delay: rnd() * 3.4,
    min: 0.12 + rnd() * 0.3,
    max: 0.5 + rnd() * 0.5,
  }));
})();

const CONFETTI = (() => {
  const rnd = mulberry32(29);
  const colors = ["#f9a8c9", "#ffd6e8", "#ffe9a8", "#c8b6ff", "#a8e6cf", "#d94f8c"];
  return Array.from({ length: 36 }, (_, i) => ({
    left: rnd() * 100,
    delay: rnd() * 6,
    dur: 7 + rnd() * 6,
    color: colors[i % colors.length],
    size: 6 + rnd() * 8,
    round: rnd() > 0.5,
  }));
})();

/* ---------- общие стили ---------- */

/** Проявление длинных списков: каждый элемент со своей задержкой. */
function staggerStyle(offset: number, ratio: number): CSSProperties {
  const p = clamp01((1 - Math.abs(offset)) * 2.2 - ratio * 1.1);
  return {
    opacity: p,
    transform: `translate3d(0, ${((1 - p) * 24).toFixed(1)}px, 0)`,
  };
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/* ---------- автоподхват медиа из папки подарка ---------- */

function probeImage(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      img.onload = null;
      img.onerror = null;
      resolve(ok);
    };
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    setTimeout(() => finish(false), 4000);
    img.src = url;
  });
}

function probeVideo(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), 4000);
    v.oncanplay = () => finish(true);
    v.onerror = () => finish(false);
    v.src = url;
  });
}

function useProbedSrc(
  candidates: string[],
  probe: (url: string) => Promise<boolean>
): string | null {
  const [src, setSrc] = useState<string | null>(null);
  const key = candidates.join("|");
  useEffect(() => {
    let alive = true;
    const run = async () => {
      for (const url of key.split("|")) {
        if (!alive) return;
        if (await probe(url)) {
          if (alive) setSrc(url);
          return;
        }
      }
    };
    void run();
    return () => {
      alive = false;
    };
  }, [key, probe]);
  return src;
}

/* ---------- задувание свечей микрофоном ---------- */

type MicStatus = "idle" | "listening" | "denied";

function useBlowMic(active: boolean, onBlow: () => void): MicStatus {
  const [status, setStatus] = useState<MicStatus>("idle");

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let loud = 0;
    let done = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;

    const teardown = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx) void ctx.close();
    };

    const run = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (done) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        setStatus("listening");
        const loop = () => {
          if (done) return;
          analyser.getByteFrequencyData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) sum += buf[i];
          if (sum / buf.length > 48) loud += 1;
          else loud = Math.max(0, loud - 1);
          if (loud >= 6) {
            teardown();
            setStatus("idle");
            onBlow();
            return;
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
      } catch {
        if (!done) setStatus("denied");
      }
    };

    void run();
    return teardown;
  }, [active, onBlow]);

  return active ? status : "idle";
}

/* ---------- каркас сцены ---------- */

function SceneShell({
  offset,
  children,
}: {
  offset: number;
  children: ReactNode;
}) {
  const abs = Math.abs(offset);
  const near = abs < 0.5;
  return (
    <section
      aria-hidden={!near}
      className="absolute inset-0 overflow-hidden"
      style={{
        color: "var(--story-fg)",
        opacity: clamp01((1 - abs) * 3.2),
        visibility: abs < 0.999 ? "visible" : "hidden",
        pointerEvents: near ? "auto" : "none",
        willChange: "transform, opacity",
        ...layerStyle(offset, 100, `scale(${(1 - abs * 0.05).toFixed(3)})`),
      }}
    >
      {children}
    </section>
  );
}

/* ---------- сцены ---------- */

function CoverScene({ offset, accent, goto }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center gap-4 text-center md:gap-5">
        <div style={revealStyle(offset, 0)}>
          <Chip accent={accent}>{story.cover.chip}</Chip>
        </div>
        <h1
          style={revealStyle(offset, 1)}
          className="font-display text-4xl font-bold leading-tight md:text-6xl"
        >
          {story.cover.titleTop}
          <br />
          <span style={{ color: accent }}>{story.cover.titleName}</span>
        </h1>
        <p style={revealStyle(offset, 2)} className="font-hand text-2xl opacity-90 md:text-3xl">
          {story.cover.subtitle}
        </p>
        <div style={revealStyle(offset, 3)} className="py-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/scenes/hero.webp"
            alt="Акварельный котик с подарком"
            draggable={false}
            className="floaty mx-auto w-44 object-cover shadow-2xl md:w-[min(18rem,34vh)] lg:w-[min(20rem,36vh)]"
            style={{
              borderRadius: "var(--story-radius)",
              boxShadow: imgShadow(accent),
            }}
          />
        </div>
        <div style={revealStyle(offset, 4)}>
          <SoftButton accent={accent} onClick={() => goto(1)}>
            {story.cover.button}
          </SoftButton>
        </div>
        <p style={revealStyle(offset, 5)} className="text-[11px] uppercase tracking-[0.3em] opacity-60">
          {story.cover.hint}
        </p>
      </SceneFrame>
      <div className="pointer-events-none absolute inset-0" style={layerStyle(offset, 116)}>
        <Heart
          className="floaty absolute left-[12%] top-[18%] h-8 w-8 opacity-30"
          style={{ color: accent, animationDelay: "-1s" }}
        />
        <Heart
          className="floaty absolute right-[14%] top-[26%] h-5 w-5 opacity-25"
          style={{ color: accent, animationDelay: "-2.5s" }}
        />
        <Sparkles className="twinkle absolute bottom-[24%] left-[20%] h-6 w-6 opacity-40" style={{ color: accent }} />
      </div>
    </SceneShell>
  );
}

function BirthScene({ offset, accent }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col items-center gap-6 md:flex-row md:gap-12">
        <div className="order-2 max-w-xl md:order-1">
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.birth.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold leading-tight md:text-5xl"
          >
            {story.birth.title}
          </h2>
          <p style={revealStyle(offset, 2)} className="mt-5 text-base leading-relaxed opacity-85 md:text-lg">
            {story.birth.text}
          </p>
        </div>
        <div style={revealStyle(offset, 2)} className="order-1 w-full max-w-[260px] md:order-2 md:max-w-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/scenes/memory.webp"
            alt="Акварельная малышка"
            draggable={false}
            className="floaty w-full object-cover shadow-2xl"
            style={{
              borderRadius: "var(--story-radius)",
              boxShadow: imgShadow(accent),
            }}
          />
        </div>
      </SceneFrame>
      <div className="pointer-events-none absolute inset-0" style={layerStyle(offset, 114)}>
        <Heart className="floaty absolute left-[8%] top-[20%] h-6 w-6 opacity-25" style={{ color: accent }} />
        <Heart className="floaty absolute right-[10%] bottom-[18%] h-9 w-9 opacity-20" style={{ color: accent, animationDelay: "-2s" }} />
      </div>
    </SceneShell>
  );
}

function ChildhoodScene({ offset, accent }: ViewProps) {
  const photo = useProbedSrc(photoCandidates("photo-1"), probeImage);
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col items-center gap-6 md:flex-row md:gap-12">
        <div className="order-1 w-full max-w-[280px] md:order-2 md:max-w-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photo ?? "/scenes/childhood.webp"}
            alt="Котик из детства"
            draggable={false}
            className="w-full object-cover shadow-2xl"
            style={{
              borderRadius: "var(--story-radius)",
              boxShadow: imgShadow(accent),
            }}
          />
        </div>
        <div className="order-2 max-w-xl md:order-1">
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.childhood.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold leading-tight md:text-5xl"
          >
            {story.childhood.title}
          </h2>
          <p style={revealStyle(offset, 2)} className="mt-5 text-base leading-relaxed opacity-85 md:text-lg">
            {story.childhood.text}
          </p>
        </div>
      </SceneFrame>
      <div className="pointer-events-none absolute inset-0" style={layerStyle(offset, 114)}>
        <Cat className="floaty absolute right-[8%] top-[16%] h-8 w-8 opacity-20" style={{ color: accent }} />
        <Cat className="floaty absolute bottom-[14%] left-[7%] h-6 w-6 opacity-20" style={{ color: accent, animationDelay: "-3s" }} />
      </div>
    </SceneShell>
  );
}

const FRIEND_TILTS = [-4, 2, -2];

function FriendsScene({ offset, accent }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center gap-6 text-center">
        <div>
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.friends.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold leading-tight md:text-5xl"
          >
            {story.friends.title}
          </h2>
          <p style={revealStyle(offset, 2)} className="mt-4 text-base opacity-85 md:text-lg">
            {story.friends.text}
          </p>
        </div>
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center justify-center gap-4 md:flex-row md:items-stretch">
          {story.friends.chats.map((chat, i) => (
            <div
              key={chat.name}
              style={staggerStyle(offset, 0.25 + i * 0.14)}
              className="w-full max-w-xs md:w-auto"
            >
              <div
                style={{
                  transform: `rotate(${FRIEND_TILTS[i % FRIEND_TILTS.length]}deg)`,
                  borderRadius: "var(--story-radius)",
                }}
                className={`${sceneCard} p-5 text-left`}
              >
                <Smile className="h-5 w-5" style={{ color: accent }} />
                <p className="mt-2 font-hand text-xl leading-snug">{chat.text}</p>
                <p className="mt-2 text-[10px] uppercase tracking-[0.22em] opacity-60">{chat.name}</p>
              </div>
            </div>
          ))}
        </div>
      </SceneFrame>
      <div className="pointer-events-none absolute inset-0" style={layerStyle(offset, 114)}>
        <Heart className="floaty absolute left-[10%] top-[22%] h-6 w-6 opacity-25" style={{ color: accent }} />
        <Smile
          className="floaty absolute bottom-[20%] right-[12%] h-8 w-8 opacity-20"
          style={{ color: accent, animationDelay: "-2.4s" }}
        />
      </div>
    </SceneShell>
  );
}

function QuoteScene({ offset, accent }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center text-center">
        <blockquote className="mx-auto max-w-3xl">
          <div
            style={{ ...revealStyle(offset, 0), color: accent }}
            className="font-hand text-7xl leading-none opacity-40"
          >
            «
          </div>
          <p style={revealStyle(offset, 1)} className="font-hand text-3xl leading-snug md:text-5xl">
            {story.quote.text}
          </p>
          <footer style={revealStyle(offset, 2)} className="mt-6 text-xs uppercase tracking-[0.3em] opacity-60">
            {story.quote.footer}
          </footer>
        </blockquote>
        <div className="mt-10 flex justify-center gap-5 opacity-25">
          {[0, 1, 2].map((i) => (
            <span key={i} style={staggerStyle(offset, 0.3 + i * 0.12)}>
              <Cat className="h-7 w-7" style={{ color: accent, transform: `rotate(${(i - 1) * 14}deg)` }} />
            </span>
          ))}
        </div>
      </SceneFrame>
    </SceneShell>
  );
}

function MusicScene({ offset, accent, near }: ViewProps) {
  const { playing, toggle } = useMusic();
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col items-center gap-6 text-center md:flex-row md:gap-12 md:text-left">
        <div className="order-1 w-full max-w-[240px] md:max-w-xs">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/scenes/music.webp"
            alt="Котик с музыкальной шкатулкой"
            draggable={false}
            className={cn("w-full object-cover shadow-2xl", playing && "floaty")}
            style={{
              borderRadius: "var(--story-radius)",
              boxShadow: imgShadow(accent),
            }}
          />
        </div>
        <div className="max-w-xl">
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.music.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold leading-tight md:text-5xl"
          >
            {story.music.title}
          </h2>
          <p style={revealStyle(offset, 2)} className="mt-5 text-base leading-relaxed opacity-85 md:text-lg">
            {story.music.text}
          </p>
          <div style={revealStyle(offset, 3)} className="mt-6">
            <SoftButton accent={accent} onClick={toggle}>
              <span className="inline-flex items-center gap-2">
                <Music2 size={16} />
                {playing ? story.music.buttonOn : story.music.buttonOff}
              </span>
            </SoftButton>
          </div>
        </div>
      </SceneFrame>
      {playing && near && (
        <div className="pointer-events-none absolute inset-0" style={layerStyle(offset, 115)}>
          <Music2 className="floaty absolute left-[18%] top-[22%] h-7 w-7 opacity-40" style={{ color: accent }} />
          <Music2 className="floaty absolute right-[22%] top-[30%] h-5 w-5 opacity-35" style={{ color: accent, animationDelay: "-1.6s" }} />
          <Music2 className="floaty absolute bottom-[24%] right-[12%] h-8 w-8 opacity-30" style={{ color: accent, animationDelay: "-3.1s" }} />
        </div>
      )}
    </SceneShell>
  );
}

function StarsScene({ offset, accent }: ViewProps) {
  const wishes = story.stars.wishes;
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center gap-6">
        <div className="text-center">
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.stars.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold md:text-5xl"
          >
            {story.stars.title}
          </h2>
          <p style={revealStyle(offset, 2)} className="mt-2 text-sm opacity-70">
            {story.stars.note}
          </p>
        </div>
        <ul
          className={`${sceneCard} mx-auto grid w-full max-w-3xl grid-cols-1 gap-x-10 gap-y-3 p-6 sm:grid-cols-2 md:p-8`}
          style={{ borderRadius: "var(--story-radius)" }}
        >
          {wishes.map((wish, i) => (
            <li
              key={wish}
              style={staggerStyle(offset, i / wishes.length)}
              className="flex items-center gap-3 text-sm md:text-[15px]"
            >
              <Star className="h-4 w-4 shrink-0" style={{ color: accent }} />
              <span className="opacity-90">{wish}</span>
            </li>
          ))}
        </ul>
      </SceneFrame>
    </SceneShell>
  );
}

function CinemaScene({ offset, accent }: ViewProps) {
  const video = useProbedSrc(videoCandidates(), probeVideo);
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center gap-6 text-center">
        <div>
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.cinema.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold md:text-5xl"
          >
            {story.cinema.title}
          </h2>
        </div>
        {video ? (
          <video
            style={{ ...revealStyle(offset, 2), borderRadius: "var(--story-radius)" }}
            className="mx-auto block max-h-[58vh] w-auto max-w-full border border-white/20 bg-black shadow-2xl"
            src={video}
            controls
            playsInline
            preload="metadata"
            poster="/scenes/cinema.webp"
          />
        ) : (
          <div
            style={{ ...revealStyle(offset, 2), borderRadius: "var(--story-radius)" }}
            className="relative mx-auto aspect-video w-full max-w-4xl overflow-hidden border border-white/20 bg-black/40 shadow-2xl"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/scenes/cinema.webp"
              alt="Афиша нашего кино"
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
            />
          </div>
        )}
      </SceneFrame>
    </SceneShell>
  );
}

const POLAROID_TILTS = [-6, 4, -3, 7];

function PolaroidCard({
  file,
  caption,
  offset,
  ratio,
  tilt,
}: {
  file: string;
  caption: string;
  offset: number;
  ratio: number;
  tilt: number;
}) {
  const src = useProbedSrc(photoCandidates(file), probeImage);
  return (
    <div style={staggerStyle(offset, ratio)}>
      <figure
        className="transition-transform duration-300 hover:z-10 hover:scale-105"
        style={{ transform: `rotate(${tilt}deg)` }}
      >
        <div className="w-36 rounded-xl bg-white p-2.5 pb-9 shadow-xl md:w-48 lg:w-52 xl:w-60">
          <div
          className="relative aspect-square overflow-hidden rounded-[10px] bg-rose-100"
        >
            {src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={src}
                alt={caption}
                draggable={false}
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-rose-300">
                <Cat className="h-9 w-9" />
                <Camera className="h-4 w-4 opacity-60" />
              </div>
            )}
          </div>
          <figcaption className="pt-2 text-center font-hand text-lg text-stone-500">
            {caption}
          </figcaption>
        </div>
      </figure>
    </div>
  );
}

function PolaroidScene({ offset, accent }: ViewProps) {
  const photos = story.polaroids.photos;
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center gap-8">
        <div className="text-center">
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.polaroids.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold md:text-5xl"
          >
            {story.polaroids.title}
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-5 md:gap-7">
          {photos.map((photo, i) => (
            <PolaroidCard
              key={photo.file}
              file={photo.file}
              caption={photo.caption}
              offset={offset}
              ratio={i / photos.length}
              tilt={POLAROID_TILTS[i % POLAROID_TILTS.length]}
            />
          ))}
        </div>
        <p style={revealStyle(offset, 4)} className="text-center text-sm opacity-70">
          {story.polaroids.footer}
        </p>
      </SceneFrame>
    </SceneShell>
  );
}

function DreamsScene({ offset, accent }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center gap-6">
        <div className="text-center">
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.dreams.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold md:text-5xl"
          >
            {story.dreams.title}
          </h2>
          <p style={revealStyle(offset, 2)} className="mt-2 text-sm opacity-70">
            {story.dreams.note}
          </p>
        </div>
        <div className="mx-auto grid w-full max-w-4xl gap-4 md:grid-cols-3">
          {story.dreams.tickets.map((ticket, i) => (
            <div
              key={ticket.no}
              style={{
                ...staggerStyle(offset, 0.3 + i * 0.12),
                borderRadius: "var(--story-radius)",
              }}
              className={`${sceneCard} p-5 text-left`}
            >
              <div className="flex items-center justify-between">
                <span className="font-display text-2xl font-bold" style={{ color: accent }}>
                  {ticket.no}
                </span>
                <MoonStar className="h-5 w-5 opacity-70" style={{ color: accent }} />
              </div>
              <p className="mt-2 font-hand text-xl leading-snug">{ticket.title}</p>
              <p className="mt-1.5 text-xs opacity-70">{ticket.sub}</p>
            </div>
          ))}
        </div>
      </SceneFrame>
    </SceneShell>
  );
}

function LetterScene({ offset, accent }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col justify-center">
        <div className="mx-auto w-full max-w-2xl" style={revealStyle(offset, 0)}>
          <div
            className="bg-[#fffdf5] p-6 shadow-2xl md:p-10"
            style={{ transform: "rotate(-1.2deg)", borderRadius: "var(--story-radius)" }}
          >
            {/* Письмо может не влезть целиком — крутим его внутри, не сдвигая сцены */}
            <div
              className="max-h-[52vh] overflow-y-auto pr-1 md:max-h-[56vh]"
              style={{ touchAction: "pan-y" }}
              onWheel={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
            >
              <p className="font-hand text-2xl" style={{ color: accent }}>
                {story.letter.title}
              </p>
              {story.letter.paragraphs.map((paragraph, i) => (
                <p
                  key={i}
                  className="mt-3 font-hand text-xl leading-relaxed text-stone-700 md:text-2xl"
                >
                  {paragraph}
                </p>
              ))}
              <p className="mt-5 text-right font-hand text-2xl text-stone-800">
                {story.letter.signature}
              </p>
            </div>
          </div>
        </div>
      </SceneFrame>
    </SceneShell>
  );
}

function CakeScene({ offset, accent, near }: ViewProps) {
  const [lit, setLit] = useState(true);
  const [micOn, setMicOn] = useState(false);
  const blow = useCallback(() => {
    setLit(false);
    music.puff();
    window.setTimeout(() => music.puff(), 220);
    window.setTimeout(() => music.chime(659.25), 520);
  }, []);
  const micStatus = useBlowMic(micOn && near && lit, blow);

  return (
    <SceneShell offset={offset}>
      <SceneFrame className="flex-col items-center gap-5 text-center">
        <div>
          <div style={revealStyle(offset, 0)}>
            <Chip accent={accent}>{story.cake.chip}</Chip>
          </div>
          <h2
            style={revealStyle(offset, 1)}
            className="mt-4 font-display text-3xl font-bold md:text-5xl"
          >
            {story.cake.title}
          </h2>
        </div>
        <div style={revealStyle(offset, 2)} className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/scenes/cake.webp"
            alt="Торт со свечами"
            draggable={false}
            className="w-56 object-cover shadow-2xl transition duration-700 md:w-72"
            style={{
              borderRadius: "var(--story-radius)",
              filter: imgFilter(lit ? "" : "brightness(0.55) saturate(0.75)"),
              boxShadow: imgShadow(accent),
            }}
          />
          {!lit && (
            <p
              className="fade-in absolute -bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap bg-black/45 px-4 py-1.5 font-hand text-xl text-amber-100 backdrop-blur"
              style={{ borderRadius: "var(--story-chip-radius)" }}
            >
              {story.cake.wishNote}
            </p>
          )}
        </div>
        <div style={revealStyle(offset, 3)} className="flex flex-wrap items-center justify-center gap-3">
          {lit ? (
            <>
              <SoftButton accent={accent} onClick={blow}>
                <span className="inline-flex items-center gap-2">
                  <Wind size={16} />
                  {story.cake.blow}
                </span>
              </SoftButton>
              <button
                type="button"
                onClick={() => setMicOn((v) => !v)}
                className="bg-white/20 px-5 py-3 text-xs font-bold uppercase tracking-wider backdrop-blur transition hover:bg-white/35 active:scale-95"
                style={{ color: "var(--story-fg)", borderRadius: "var(--story-btn-radius)" }}
              >
                <span className="inline-flex items-center gap-2">
                  <Mic size={14} />
                  {story.cake.mic}
                </span>
              </button>
            </>
          ) : (
            <>
              <span
                className="bg-black/25 px-5 py-2.5 font-hand text-xl text-amber-100 backdrop-blur"
                style={{ borderRadius: "var(--story-chip-radius)" }}
              >
                {story.cake.wished}
              </span>
              <button
                type="button"
                onClick={() => setLit(true)}
                className="bg-white/20 px-5 py-3 text-xs font-bold uppercase tracking-wider backdrop-blur transition hover:bg-white/35 active:scale-95"
                style={{ color: "var(--story-fg)", borderRadius: "var(--story-btn-radius)" }}
              >
                {story.cake.relight}
              </button>
            </>
          )}
        </div>
        <p style={revealStyle(offset, 4)} className="h-5 text-xs opacity-70">
          {lit
            ? micStatus === "listening"
              ? story.cake.statusListening
              : micStatus === "denied"
                ? story.cake.statusMicOff
                : story.cake.statusIdle
            : null}
        </p>
      </SceneFrame>
    </SceneShell>
  );
}

function FinaleScene({ offset, accent, goto }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {CONFETTI.map((c, i) => (
          <span
            key={i}
            className="confetti absolute block"
            style={{
              top: "-6%",
              left: `${c.left}%`,
              width: c.size,
              height: c.round ? c.size : c.size * 0.45,
              backgroundColor: c.color,
              borderRadius: c.round ? "9999px" : "2px",
              animationDelay: `${c.delay}s`,
              animationDuration: `${c.dur}s`,
            }}
          />
        ))}
      </div>
      <SceneFrame className="flex-col justify-center gap-5 text-center md:gap-6">
        <div style={revealStyle(offset, 0)}>
          <Chip accent={accent}>{story.from}</Chip>
        </div>
        <h2
          style={revealStyle(offset, 1)}
          className="font-display text-4xl font-bold md:text-6xl"
        >
          {story.finale.titleTop} <span style={{ color: accent }}>{story.finale.titleName}</span>
        </h2>
        <p style={revealStyle(offset, 2)} className="font-hand text-2xl opacity-90 md:text-3xl">
          {story.finale.text}
        </p>
        <div className="mx-auto grid w-full max-w-4xl gap-4 md:grid-cols-3">
          {story.finale.wishes.map((wish, i) => (
            <div
              key={wish.text}
              style={{
                ...staggerStyle(offset, 0.35 + i * 0.12),
                borderRadius: "var(--story-radius)",
              }}
              className={`${sceneCard} p-5 text-left`}
            >
              <Star className="h-5 w-5" style={{ color: accent }} />
              <p className="mt-2 text-sm leading-relaxed opacity-95">{wish.text}</p>
              <p className="mt-2 font-hand text-lg opacity-75">{wish.reward}</p>
            </div>
          ))}
        </div>
        <div style={revealStyle(offset, 4)}>
          <SoftButton accent={accent} onClick={() => goto(0)}>
            {story.finale.button}
          </SoftButton>
        </div>
      </SceneFrame>
      <div className="pointer-events-none absolute inset-0" style={layerStyle(offset, 115)}>
        <Heart className="floaty absolute left-[10%] top-[24%] h-7 w-7 opacity-30" style={{ color: accent }} />
        <Heart className="floaty absolute right-[12%] top-[36%] h-5 w-5 opacity-25" style={{ color: accent, animationDelay: "-2.2s" }} />
        <Heart className="floaty absolute bottom-[18%] left-[24%] h-4 w-4 opacity-20" style={{ color: accent, animationDelay: "-4s" }} />
      </div>
    </SceneShell>
  );
}

function MissingScene({ offset, accent }: ViewProps) {
  return (
    <SceneShell offset={offset}>
      <SceneFrame className="justify-center">
        <p className="font-display text-2xl opacity-70" style={{ color: accent }}>
          …
        </p>
      </SceneFrame>
    </SceneShell>
  );
}

const VIEW_BY_ID: Record<string, (p: ViewProps) => ReactElement> = {
  cover: CoverScene,
  birth: BirthScene,
  childhood: ChildhoodScene,
  friends: FriendsScene,
  quote: QuoteScene,
  music: MusicScene,
  stars: StarsScene,
  cinema: CinemaScene,
  polaroids: PolaroidScene,
  dreams: DreamsScene,
  letter: LetterScene,
  cake: CakeScene,
  finale: FinaleScene,
};

/* ---------- движок «презентации на месте» ---------- */

type Anim =
  | { kind: "glide" }
  | { kind: "tween"; from: number; to: number; start: number; duration: number };

const clampIndex = (i: number) => Math.min(COUNT - 1, Math.max(0, i));
const MAX_GLIDE = 0.14;
const STOP_GLIDE = 0.0015;

export function StoryExperience() {
  const { playing, toggle } = useMusic();
  const theme = NIGHT_THEME;
  const [pos, setPos] = useState(0);
  const posRef = useRef(0);
  const velRef = useRef(0);
  const animRef = useRef<Anim | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastStepRef = useRef(0);
  const touchRef = useRef<{ y: number; pos: number } | null>(null);

  const applyPos = useCallback((v: number) => {
    const clamped = clampIndex(v);
    posRef.current = clamped;
    setPos(clamped);
  }, []);

  const stopAnim = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    animRef.current = null;
    velRef.current = 0;
  }, []);

  // Тик живёт в ref: планировщик вызывает его через ссылку,
  // поэтому рекурсивного обращения к ещё не объявленной функции нет.
  const tickRef = useRef<(now: number) => void>(() => {});

  const ensureFrame = useCallback(() => {
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame((now) => tickRef.current(now));
    }
  }, []);

  const tick = useCallback(
    (now: number) => {
      rafRef.current = null;
      const anim = animRef.current;
      if (!anim) return;

      if (anim.kind === "glide") {
        const v = velRef.current;
        if (Math.abs(v) < STOP_GLIDE) {
          // инерция затухла — мягкий довод до ближайшей сцены
          animRef.current = {
            kind: "tween",
            from: posRef.current,
            to: Math.round(posRef.current),
            start: now,
            duration: 480,
          };
        } else {
          applyPos(posRef.current + v);
          velRef.current = v * 0.9;
          ensureFrame();
          return;
        }
      }

      const tween = animRef.current;
      if (tween && tween.kind === "tween") {
        if (Math.abs(tween.to - tween.from) < 0.002) {
          applyPos(tween.to);
          animRef.current = null;
          return;
        }
        const k = Math.min(1, (now - tween.start) / tween.duration);
        const eased = 1 - Math.pow(1 - k, 3);
        applyPos(tween.from + (tween.to - tween.from) * eased);
        if (k < 1) ensureFrame();
        else animRef.current = null;
      }
    },
    [applyPos, ensureFrame]
  );

  useEffect(() => {
    tickRef.current = tick;
  }, [tick]);

  const tweenTo = useCallback(
    (target: number, duration = 700) => {
      stopAnim();
      const to = clampIndex(target);
      if (prefersReducedMotion() || Math.abs(to - posRef.current) < 0.002) {
        applyPos(to);
        return;
      }
      animRef.current = { kind: "tween", from: posRef.current, to, start: performance.now(), duration };
      ensureFrame();
    },
    [applyPos, ensureFrame, stopAnim]
  );

  const goTo = useCallback((i: number) => tweenTo(i), [tweenTo]);

  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const d = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      if (prefersReducedMotion()) {
        // без анимаций — одна прокрутка = одна сцена
        const now = performance.now();
        if (now - lastStepRef.current < 300) return;
        lastStepRef.current = now;
        tweenTo(Math.round(posRef.current) + (d > 0 ? 1 : -1));
        return;
      }
      stopAnim();
      velRef.current = Math.max(-MAX_GLIDE, Math.min(MAX_GLIDE, velRef.current + d * 0.001));
      if (Math.abs(velRef.current) >= STOP_GLIDE) {
        animRef.current = { kind: "glide" };
      } else {
        animRef.current = {
          kind: "tween",
          from: posRef.current,
          to: Math.round(posRef.current),
          start: performance.now(),
          duration: 480,
        };
      }
      ensureFrame();
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      touchRef.current = { y: e.touches[0].clientY, pos: posRef.current };
      stopAnim();
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = touchRef.current;
      if (!t || e.touches.length !== 1) return;
      applyPos(t.pos + (t.y - e.touches[0].clientY) * 0.0032);
    };
    const onTouchEnd = () => {
      if (!touchRef.current) return;
      touchRef.current = null;
      tweenTo(Math.round(posRef.current), 420);
    };
    const onKey = (e: KeyboardEvent) => {
      const cur = Math.round(posRef.current);
      let target: number | null = null;
      if (e.key === "ArrowDown" || e.key === "PageDown" || e.key === " ") target = cur + 1;
      else if (e.key === "ArrowUp" || e.key === "PageUp") target = cur - 1;
      else if (e.key === "Home") target = 0;
      else if (e.key === "End") target = COUNT - 1;
      if (target === null) return;
      e.preventDefault();
      goTo(target);
    };
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("keydown", onKey);
      stopAnim();
    };
  }, [applyPos, ensureFrame, goTo, stopAnim, tweenTo]);

  // Музыка заводится первым свободным касанием/кликом — клики по кнопкам её не трогают
  useEffect(() => {
    const kick = (e: Event) => {
      const el = e.target as HTMLElement | null;
      if (el && typeof el.closest === "function" && el.closest("button,a")) return;
      if (!music.snap().playing) music.toggle();
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", kick);
      window.removeEventListener("wheel", kick);
      window.removeEventListener("touchstart", kick);
    };
    window.addEventListener("pointerdown", kick, { passive: true });
    window.addEventListener("keydown", kick);
    window.addEventListener("wheel", kick, { passive: true });
    window.addEventListener("touchstart", kick, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", kick);
      window.removeEventListener("wheel", kick);
      window.removeEventListener("touchstart", kick);
    };
  }, []);

  // Каждая глава может играть свою мелодию: media/<глава>.*, затем общая media/music.*
  const sceneId = SCENES[clampIndex(Math.round(pos))].id;
  useEffect(() => {
    music.setScene(sceneId);
  }, [sceneId]);

  const idx = clampIndex(Math.round(pos));

  return (
    <div
      className="story-scope fixed inset-0 select-none overflow-hidden"
      style={
        {
          background: `linear-gradient(180deg, ${theme.sky[0]}, ${theme.sky[1]})`,
          ...styleVars(theme),
        } as CSSProperties
      }
    >
      <div className="pointer-events-none absolute inset-0" style={{ opacity: theme.starsOpacity }}>
        {STARS.map((s, i) => (
          <span
            key={i}
            className="twinkle absolute rounded-full"
            style={
              {
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: s.size,
                height: s.size,
                backgroundColor: theme.accent,
                animationDelay: `${s.delay}s`,
                "--tw-min": s.min,
                "--tw-max": s.max,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="pointer-events-none absolute inset-0" style={{ background: theme.vignette }} />

      {SCENES.map((meta, i) => {
        const View = VIEW_BY_ID[meta.id] ?? MissingScene;
        const offset = i - pos;
        return (
          <View
            key={meta.id}
            offset={offset}
            accent={theme.accent}
            goto={goTo}
            near={Math.abs(offset) < 0.5}
          />
        );
      })}

      <div className="pointer-events-none absolute inset-0 z-40">
        <div
          className="absolute left-4 top-4 hidden bg-black/20 px-4 py-2 font-hand text-lg text-white backdrop-blur-sm sm:block md:left-6 md:top-5"
          style={{ borderRadius: "var(--story-chip-radius)" }}
        >
          {story.corner}
        </div>
        <div className="pointer-events-auto absolute right-4 top-4 flex items-center md:right-6 md:top-5">
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Выключить музыку" : "Включить музыку"}
            className="grid h-11 w-11 place-items-center rounded-full bg-black/25 text-white backdrop-blur-sm transition hover:bg-black/40 active:scale-95"
          >
            {playing ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
          </button>
        </div>
        <nav
          aria-label="Главы истории"
          className="pointer-events-auto absolute right-3 top-1/2 flex -translate-y-1/2 flex-col items-center gap-2 rounded-full bg-black/20 px-1.5 py-3 backdrop-blur-sm md:right-5"
        >
          {SCENES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => goTo(i)}
              title={s.label}
              aria-label={s.label}
              aria-current={i === idx ? "true" : undefined}
              className={cn(
                "w-2 rounded-full transition-all duration-300",
                i === idx ? "h-6 bg-white" : "h-2 bg-white/40 hover:bg-white/70"
              )}
            />
          ))}
        </nav>
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-3">
          <button
            type="button"
            onClick={() => goTo(idx - 1)}
            disabled={idx === 0}
            aria-label="Предыдущая сцена"
            className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-black/20 text-white backdrop-blur-sm transition hover:bg-black/35 active:scale-95 disabled:opacity-30"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => goTo(idx + 1)}
            disabled={idx === COUNT - 1}
            aria-label="Следующая сцена"
            className="pointer-events-auto grid h-10 w-10 place-items-center rounded-full bg-black/20 text-white backdrop-blur-sm transition hover:bg-black/35 active:scale-95 disabled:opacity-30"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
