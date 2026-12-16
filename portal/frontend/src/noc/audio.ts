// Âm báo của màn hình NOC (chế độ Trình chiếu): âm tự tạo bằng Web Audio (không dùng tệp âm thanh), giọng đọc tiếng Việt
// bằng Web Speech API, hàng đợi đọc lần lượt (không chồng tiếng), cài đặt lưu theo trình duyệt (localStorage).
import { useSyncExternalStore } from "react";
import type { IncidentSummary } from "../types";

// ------------------------------------------------------------------ cài đặt
export interface AudioSettings {
  sound: boolean;   // phát âm báo
  voice: boolean;   // đọc thành lời sau âm báo (khi máy có giọng vi-VN)
  volume: number;   // 0..1, dùng cho cả âm báo và giọng đọc
  remind: boolean;  // nhắc lại sự cố nghiêm trọng chưa xác nhận mỗi 60 s
}

const KEY = "obslab.nocAudio";
const DEFAULTS: AudioSettings = { sound: false, voice: true, volume: 0.7, remind: false };
const listeners = new Set<() => void>();
let settings: AudioSettings | null = null;

function load(): AudioSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<AudioSettings>) };
    // bản trước chỉ có công tắc bật/tắt âm
    return { ...DEFAULTS, sound: localStorage.getItem("obslab.nocSound") === "1" };
  } catch {
    return { ...DEFAULTS };
  }
}

export function getAudioSettings(): AudioSettings {
  return (settings ??= load());
}

export function setAudioSettings(patch: Partial<AudioSettings>) {
  settings = { ...getAudioSettings(), ...patch };
  settings.volume = Math.min(1, Math.max(0, settings.volume));
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* không lưu được: chỉ có tác dụng tới khi tải lại */
  }
  if (master && audio) master.gain.setValueAtTime(settings.volume, audio.currentTime);
  listeners.forEach((l) => l());
}

export function useAudioSettings(): AudioSettings {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, getAudioSettings);
}

/** Chỉ dùng trong test: đọc lại từ localStorage. */
export function resetAudioSettingsForTest() {
  settings = null;
}

// ------------------------------------------------------------------ Web Audio
let audio: AudioContext | null = null;
let master: GainNode | null = null;

/** Tạo/đánh thức AudioContext. Trình duyệt chỉ cho phát sau một cú bấm hay phím, nên gọi trong sự kiện người dùng. */
export function unlockAudio() {
  try {
    if (!audio) {
      audio = new AudioContext();
      master = audio.createGain();
      master.gain.value = getAudioSettings().volume;
      master.connect(audio.destination);
    }
    if (audio.state === "suspended") void audio.resume();
  } catch {
    audio = null;  // không hỗ trợ: chỉ còn giọng đọc (nếu có)
  }
}

// Tự mở âm ở lần bấm hoặc gõ phím đầu tiên sau khi tải trang (cài đặt "đang bật" được nhớ qua lần tải lại).
if (typeof window !== "undefined") {
  const first = () => {
    unlockAudio();
    window.removeEventListener("pointerdown", first, true);
    window.removeEventListener("keydown", first, true);
  };
  window.addEventListener("pointerdown", first, true);
  window.addEventListener("keydown", first, true);
}

export type Tone = "critical" | "warning" | "info" | "resolved";

/** Một nốt: dao động + đường bao âm lượng. `partials` thêm bội âm cho tiếng chuông. */
function note(at: number, freq: number, dur: number, peak: number, opts: { type?: OscillatorType; to?: number; partials?: number[] } = {}) {
  if (!audio || !master) return;
  const gain = audio.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  gain.connect(master);
  for (const [k, mult] of [1, ...(opts.partials ?? [])].entries()) {
    const osc = audio.createOscillator();
    osc.type = opts.type ?? "sine";
    osc.frequency.setValueAtTime(freq * mult, at);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to * mult, at + dur * 0.8);
    const g = audio.createGain();
    g.gain.value = k === 0 ? 1 : 0.35 / k;
    osc.connect(g).connect(gain);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
}

/** Phát âm báo, trả về thời lượng (giây) để hàng đợi chờ hết rồi mới đọc. */
export function playTone(tone: Tone): number {
  unlockAudio();
  if (!audio) return 0;
  const t = audio.currentTime + 0.03;
  switch (tone) {
    case "critical":  // 3 tiếng báo động gấp: mỗi tiếng vút lên, nghỉ ngắn
      for (let i = 0; i < 3; i++) note(t + i * 0.24, 820, 0.18, 0.32, { type: "triangle", to: 1350 });
      return 0.8;
    case "warning":   // hai nốt chuông trầm
      note(t, 392, 1.1, 0.4, { partials: [2.0, 2.76] });
      note(t + 0.45, 294, 1.3, 0.4, { partials: [2.0, 2.76] });
      return 1.6;
    case "info":      // một nốt chuông nhẹ
      note(t, 523, 0.9, 0.28, { partials: [2.0, 2.76] });
      return 0.9;
    case "resolved":  // chuông nhẹ đi xuống
      [1047, 784, 659].forEach((f, i) => note(t + i * 0.16, f, 0.7, 0.22, { partials: [2.0] }));
      return 1.1;
  }
}

// ------------------------------------------------------------------ Web Speech
let voices: SpeechSynthesisVoice[] = [];
const voiceListeners = new Set<() => void>();

function synth(): SpeechSynthesis | null {
  return typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
}

function refreshVoices() {
  voices = synth()?.getVoices() ?? [];
  voiceListeners.forEach((l) => l());
}

if (synth()) {
  refreshVoices();
  synth()!.addEventListener?.("voiceschanged", refreshVoices);
}

/** Giọng tiếng Việt tốt nhất trên máy: ưu tiên giọng "Natural"/"Online" (Edge), rồi giọng cài sẵn; không có thì null. */
export function vietnameseVoice(list: SpeechSynthesisVoice[] = voices): SpeechSynthesisVoice | null {
  const vi = list.filter((v) => v.lang.toLowerCase().replace("_", "-").startsWith("vi"));
  return vi.find((v) => /natural|online/i.test(v.name)) ?? vi.find((v) => v.localService) ?? vi[0] ?? null;
}

export function useVietnameseVoice(): SpeechSynthesisVoice | null {
  return useSyncExternalStore((l) => {
    voiceListeners.add(l);
    return () => voiceListeners.delete(l);
  }, () => vietnameseVoice());
}

/** Đọc thành lời; xong (hoặc lỗi, hoặc quá lâu) thì resolve. */
export function speak(text: string): Promise<void> {
  const s = synth();
  const voice = vietnameseVoice();
  if (!s || !voice) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = voice;
    u.lang = voice.lang;
    u.rate = 1;
    u.volume = getAudioSettings().volume;
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, 3000 + text.length * 120);  // phòng trình duyệt không gọi onend
    u.onend = done;
    u.onerror = done;
    s.speak(u);
  });
}

// ------------------------------------------------------------------ câu đọc
/** "NginxDown" -> "Nginx Down": giọng Việt đọc tên cảnh báo dễ nghe hơn. */
export function spokenName(alertname: string): string {
  return alertname.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

const LEVEL: Record<string, string> = { critical: "Cảnh báo nghiêm trọng", warning: "Cảnh báo mức cao", info: "Cảnh báo mức thấp" };

function where(i: IncidentSummary): string {
  return `${spokenName(i.alertname)} trên máy ${i.host ?? i.instance}.`;
}

export function phraseNew(i: IncidentSummary): string {
  const test = i.fault_run_id !== null ? ` Sự cố thử nghiệm, kịch bản số ${i.fault_run_id}.` : i.is_test ? " Sự cố thử nghiệm." : "";
  return `${LEVEL[i.severity] ?? "Cảnh báo"}. ${where(i)}${test}`;
}

export function phraseResolved(i: IncidentSummary): string {
  return `Đã khắc phục. ${where(i)}`;
}

export function phraseReminder(items: IncidentSummary[]): string {
  return items.length === 1
    ? `Nhắc lại: sự cố nghiêm trọng chưa xác nhận. ${where(items[0])}`
    : `Nhắc lại: còn ${items.length} sự cố nghiêm trọng chưa xác nhận.`;
}

export function toneOf(severity: string): Tone {
  return severity === "critical" ? "critical" : severity === "warning" ? "warning" : "info";
}

// ------------------------------------------------------------------ hàng đợi
export interface Announcement { tone: Tone | null; text: string; kind: "new" | "other"; severity?: string }

export interface Player {
  tone: (t: Tone) => Promise<void>;
  speak: (text: string) => Promise<void>;
  settings: () => AudioSettings;
  now: () => number;
}

const GROUP_WINDOW_MS = 10000;
const GROUP_LIMIT = 3;
const RANK: Record<string, number> = { critical: 3, warning: 2, info: 1 };

/**
 * Đọc lần lượt từng thông báo (âm báo rồi giọng đọc), không bao giờ chồng tiếng.
 * Quá 3 sự cố mới trong 10 giây: các thông báo sự cố mới chưa kịp đọc được gộp thành "Có N sự cố mới".
 */
export class Announcer {
  private queue: Announcement[] = [];
  private busy = false;
  private recentNew: number[] = [];

  constructor(private player: Player) {}

  /** Một lần hỏi thấy các sự cố mới này. */
  announceNew(items: IncidentSummary[]) {
    if (items.length === 0) return;
    const now = this.player.now();
    this.recentNew = this.recentNew.filter((t) => now - t < GROUP_WINDOW_MS);
    const inWindow = this.recentNew.length + items.length;
    items.forEach(() => this.recentNew.push(now));
    if (inWindow <= GROUP_LIMIT) {
      items.forEach((i) => this.push({ tone: toneOf(i.severity), text: phraseNew(i), kind: "new", severity: i.severity }));
      return;
    }
    // Gộp: lấy ra các thông báo sự cố mới còn đang chờ (kể cả thông báo gộp trước đó)
    const pending = this.queue.filter((a) => a.kind === "new");
    this.queue = this.queue.filter((a) => a.kind !== "new");
    const count = items.length + pending.reduce((n, a) => n + (Number(/^Có (\d+) sự cố mới/.exec(a.text)?.[1]) || 1), 0);
    const severity = [...items.map((i) => i.severity), ...pending.map((a) => a.severity ?? "info")]
      .sort((a, b) => (RANK[b] ?? 0) - (RANK[a] ?? 0))[0];
    this.push({ tone: toneOf(severity), text: `Có ${count} sự cố mới.`, kind: "new", severity });
  }

  push(a: Announcement) {
    if (!this.player.settings().sound) return;
    this.queue.push(a);
    void this.run();
  }

  /** Đang chờ đọc (để test). */
  pending(): readonly Announcement[] {
    return this.queue;
  }

  clear() {
    this.queue = [];
  }

  private async run() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        const a = this.queue.shift()!;
        const s = this.player.settings();
        if (!s.sound) continue;
        if (a.tone) await this.player.tone(a.tone);
        if (s.voice) await this.player.speak(a.text);
        await new Promise((r) => window.setTimeout(r, 350));
      }
    } finally {
      this.busy = false;
    }
  }
}

const wait = (s: number) => new Promise<void>((r) => window.setTimeout(r, s * 1000));

export const announcer = new Announcer({
  tone: (t) => wait(playTone(t)),
  speak,
  settings: getAudioSettings,
  now: () => Date.now(),
});

/** Nút "Phát thử": chuỗi âm báo rồi đọc "Đã bật âm báo" (bỏ qua công tắc âm để người dùng nghe được ngay). */
export async function playTest() {
  unlockAudio();
  synth()?.cancel();
  await wait(playTone("critical"));
  await wait(playTone("warning") * 0.6);
  await wait(playTone("resolved"));
  if (getAudioSettings().voice) await speak("Đã bật âm báo.");
}
