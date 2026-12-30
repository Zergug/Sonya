"use client";

import { cn } from "@/lib/utils";
import type { CSSProperties, ReactNode } from "react";

export type SceneProps = {
  offset: number;
  accent: string;
  goto: (i: number) => void;
};

/** Единая карточка сцены: одна рамка, «стекло» и радиус на все списки и билеты. */
export const sceneCard =
  "border border-white/20 bg-white/10 [backdrop-filter:blur(var(--story-glass-blur,8px))]";

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Параллакс-слой: чем больше strength, тем сильнее слой отстаёт от сцены. */
export function layerStyle(offset: number, strength: number, extra = ""): CSSProperties {
  return {
    transform: `translate3d(0, ${(offset * strength).toFixed(2)}vh, 0)${extra ? ` ${extra}` : ""}`,
  };
}

/** Последовательное «проявление» элементов при входе сцены. */
export function revealStyle(offset: number, step: number): CSSProperties {
  const p = clamp01((1 - Math.abs(offset)) * 1.5 - step * 0.16);
  return {
    opacity: p,
    transform: `translate3d(0, ${((1 - p) * 28).toFixed(1)}px, 0)`,
  };
}

export function SceneFrame({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mx-auto flex h-full w-full max-w-6xl items-center px-5 pb-24 pt-16 md:px-10",
        className
      )}
    >
      {children}
    </div>
  );
}

export function Chip({ children, accent }: { children: ReactNode; accent?: string }) {
  return (
    <span
      className="inline-block bg-white/15 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.22em] [backdrop-filter:blur(var(--story-glass-blur,8px))]"
      style={{
        borderRadius: "var(--story-chip-radius, 9999px)",
        ...(accent ? { color: accent } : {}),
      }}
    >
      {children}
    </span>
  );
}

export function SoftButton({
  children,
  onClick,
  accent,
  className,
}: {
  children: ReactNode;
  onClick: () => void;
  accent: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "px-7 py-3.5 font-display text-sm font-bold uppercase tracking-wider shadow-xl transition hover:scale-105 active:scale-95",
        className
      )}
      style={{
        borderRadius: "var(--story-btn-radius, 9999px)",
        backgroundColor: accent,
        color: "var(--story-btn-text, #4c0519)",
      }}
    >
      {children}
    </button>
  );
}
