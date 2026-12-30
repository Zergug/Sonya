import raw from "@/app/story.json";

/** Весь текст истории живёт в src/app/story.json — его можно править без кода. */
export const story = raw;

const IMAGE_EXTS = ["jpg", "jpeg", "png", "webp", "JPG", "PNG", "WEBP"];
const AUDIO_EXTS = ["mp3", "MP3", "ogg", "OGG", "wav", "WAV", "m4a", "M4A"];

/** Все варианты имени одного фото: photo-1 → /media/photo-1.jpg, /media/photo-1.png… */
export function photoCandidates(base: string): string[] {
  return IMAGE_EXTS.map((ext) => `/media/${base}.${ext}`);
}

export function videoCandidates(base = "video-1"): string[] {
  return ["mp4", "webm", "mov", "MOV"].map((ext) => `/media/${base}.${ext}`);
}

/** Своя мелодия сцены — файл по её id (у шкатулки id «music», но имя файла
 *  music-1: «music» занят общей мелодией). */
export function sceneTrackUrls(sceneId: string | null): string[] {
  const base = sceneId === "music" ? "music-1" : sceneId;
  return base ? AUDIO_EXTS.map((ext) => `/media/${base}.${ext}`) : [];
}

/** Общая мелодия всего сайта — /media/music.*. */
export function defaultTrackUrls(): string[] {
  return AUDIO_EXTS.map((ext) => `/media/music.${ext}`);
}
