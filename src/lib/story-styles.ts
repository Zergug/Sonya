/**
 * Оформление истории: одна тема — «Ночь». Задаёт цвета неба, акцент, цвет текста,
 * виньетку, звёзды и силу «стекла» (блюр и тени карточек).
 * Композиция сцен от оформления не зависит.
 */

export type Theme = {
  id: string;
  name: string;
  /** Небо истории: градиент из двух цветов (верх, низ). */
  sky: [string, string];
  /** Акцент: кнопки, звёзды, иконки и выделения. */
  accent: string;
  /** Основной цвет текста. */
  fg: string;
  /** Цвет текста на акцентных кнопках. */
  btnText: string;
  /** Мягкая виньетка поверх неба. */
  vignette: string;
  /** Насколько заметны звёзды на небе. */
  starsOpacity: number;
  /** Сила «стекла»: блюр карточек, чипов и плашек. */
  blur: string;
  /** Регистр и разрядка заголовков. */
  headingTransform?: string;
  tracking?: string;
};

export const NIGHT_THEME: Theme = {
  id: "night",
  name: "Ночь",
  sky: ["#2a2148", "#0f0b22"],
  accent: "#f0a6ce",
  fg: "#f2ecff",
  btnText: "#4a1533",
  vignette:
    "radial-gradient(130% 100% at 50% 0%, transparent 55%, rgba(0, 0, 0, 0.4) 100%)",
  starsOpacity: 0.8,
  blur: "12px",
  headingTransform: "uppercase",
  tracking: "0.08em",
};

/** Тень иллюстраций: мягкая цветная дымка под акварель — оттенок задаёт тема. */
export function imgShadow(accent: string): string {
  return `0 24px 70px -24px ${accent}`;
}

/** Фильтр фото; extra добавляет ситуативные эффекты (например, задутые свечи). */
export function imgFilter(extra = ""): string | undefined {
  return extra || undefined;
}

/** CSS-переменные темы для корня истории: шрифты, радиусы, текст, блюр стекла. */
export function styleVars(theme: Theme): Record<string, string> {
  return {
    "--font-display": `"Comfortaa", "Comic Sans MS", system-ui, sans-serif`,
    "--font-hand": `"Marck Script", "Segoe Script", cursive`,
    "--story-radius": "2rem",
    "--story-chip-radius": "9999px",
    "--story-btn-radius": "9999px",
    "--story-fg": theme.fg,
    "--story-btn-text": theme.btnText,
    "--story-glass-blur": theme.blur,
    ...(theme.headingTransform
      ? { "--story-heading-transform": theme.headingTransform }
      : {}),
    ...(theme.tracking ? { "--story-tracking": theme.tracking } : {}),
  };
}
