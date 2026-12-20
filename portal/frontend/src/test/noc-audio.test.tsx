import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import { setPresent } from "../display";
import {
  announcer, Announcer, phraseNew, phraseReminder, phraseResolved, resetAudioSettingsForTest, setAudioSettings,
  spokenName, vietnameseVoice, type AudioSettings, type Tone,
} from "../noc/audio";
import { mockFetch, overviewData, overviewRoutes } from "./mockApi";

const base = overviewData().latest_incidents[0];  // NginxDown, web, critical
type Inc = typeof base;
const inc = (p: Partial<Inc>): Inc => ({ ...base, ...p });

afterEach(() => resetAudioSettingsForTest());

describe("câu đọc", () => {
  it("theo mức độ, có phần thử nghiệm, hết sự cố, nhắc lại", () => {
    expect(spokenName("NginxDown")).toBe("Nginx Down");
    expect(phraseNew(base as never)).toBe("Cảnh báo nghiêm trọng. Nginx Down trên máy web.");
    expect(phraseNew({ ...inc({}), is_test: true } as never)).toBe("Cảnh báo nghiêm trọng. Nginx Down trên máy web. Sự cố thử nghiệm.");
    expect(phraseNew(inc({ severity: "warning", alertname: "HostHighCpu", fault_run_id: 4 }) as never))
      .toBe("Cảnh báo mức cao. Host High Cpu trên máy web. Sự cố thử nghiệm, kịch bản số 4.");
    expect(phraseResolved(base as never)).toBe("Đã khắc phục. Nginx Down trên máy web.");
    expect(phraseReminder([base, inc({ id: 9 })] as never)).toBe("Nhắc lại: còn 2 sự cố nghiêm trọng chưa xác nhận.");
  });

  it("chọn giọng tiếng Việt, ưu tiên giọng Natural; không có thì null", () => {
    const v = (name: string, lang: string, localService = true) => ({ name, lang, localService }) as SpeechSynthesisVoice;
    expect(vietnameseVoice([v("David", "en-US")])).toBeNull();
    expect(vietnameseVoice([v("An", "vi-VN"), v("Microsoft HoaiMy Online (Natural)", "vi-VN", false)])?.name)
      .toBe("Microsoft HoaiMy Online (Natural)");
  });
});

describe("hàng đợi đọc", () => {
  function make(settings: Partial<AudioSettings> = {}) {
    const log: string[] = [];
    let t = 0;
    let release: (() => void) | null = null;
    const player = {
      tone: (x: Tone) => { log.push(`tone:${x}`); return Promise.resolve(); },
      speak: (s: string) => { log.push(`say:${s}`); return new Promise<void>((r) => { release = r; }); },
      settings: () => ({ sound: true, voice: true, volume: 1, remind: false, ...settings }),
      now: () => t,
    };
    return { a: new Announcer(player), log, tick: (ms: number) => { t += ms; }, finish: () => release?.() };
  }

  it("đọc lần lượt, không chồng: thông báo sau chờ thông báo trước đọc xong", async () => {
    const { a, log, finish } = make();
    a.announceNew([base as never]);
    a.announceNew([inc({ id: 8, severity: "warning", alertname: "HostHighCpu" }) as never]);
    await Promise.resolve();
    expect(log).toEqual(["tone:critical", "say:Cảnh báo nghiêm trọng. Nginx Down trên máy web."]);
    expect(a.pending()).toHaveLength(1);
    vi.useFakeTimers();
    finish();
    await vi.advanceTimersByTimeAsync(400);
    vi.useRealTimers();
    expect(log.slice(2)).toEqual(["tone:warning", "say:Cảnh báo mức cao. Host High Cpu trên máy web."]);
  });

  it("quá 3 sự cố trong 10 giây thì gộp các thông báo chưa đọc thành 'Có N sự cố mới'", async () => {
    const { a, tick } = make();
    a.announceNew([inc({ id: 1 })] as never);           // đang đọc
    a.announceNew([inc({ id: 2, severity: "warning" })] as never);
    tick(3000);
    a.announceNew([inc({ id: 3, severity: "info" }), inc({ id: 4, severity: "warning" })] as never);  // 4 trong 10 s
    expect(a.pending()).toEqual([{ tone: "warning", text: "Có 3 sự cố mới.", kind: "new", severity: "warning" }]);
    tick(11000);
    a.announceNew([inc({ id: 5 })] as never);           // hết cửa sổ: đọc riêng
    expect(a.pending().at(-1)?.text).toBe("Cảnh báo nghiêm trọng. Nginx Down trên máy web.");
  });

  it("tắt giọng đọc thì chỉ phát âm báo; tắt âm thì không xếp hàng", async () => {
    const off = make({ voice: false });
    off.a.push({ tone: "resolved", text: "Đã khắc phục.", kind: "other" });
    await Promise.resolve();
    expect(off.log).toEqual(["tone:resolved"]);
    const mute = make({ sound: false });
    mute.a.announceNew([base as never]);
    expect(mute.a.pending()).toHaveLength(0);
    expect(mute.log).toEqual([]);
  });
});

describe("menu âm báo và phát hiện hết sự cố", () => {
  function setup(items: Inc[]) {
    const state = { items };
    mockFetch({
      ...overviewRoutes(),
      "/api/incidents": () => ({ body: { items: state.items, total: state.items.length, page: 1, page_size: 200 } }),
    });
    sessionStorage.setItem("obslab.token", "tok");
    window.history.pushState({}, "", "/tong-quan");
    return state;
  }

  it("menu: bật âm, giọng (không có giọng vi thì báo), âm lượng, nhắc lại; lưu vào localStorage", async () => {
    setup([]);
    setPresent(true);
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Âm báo" }));
    const dlg = screen.getByRole("dialog", { name: "Cài đặt âm báo" });
    expect(dlg).toHaveTextContent("Máy này không có giọng tiếng Việt: chỉ phát âm báo.");
    expect(screen.getByRole("checkbox", { name: "Đọc thành lời (tiếng Việt)" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: /Phát âm báo/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: /Nhắc lại sự cố nghiêm trọng/ }));
    const saved = JSON.parse(localStorage.getItem("obslab.nocAudio")!);
    expect(saved).toMatchObject({ sound: true, remind: true, volume: 0.7 });
    expect(screen.getByRole("button", { name: "Phát thử" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");  // Esc đóng menu, chưa thoát chế độ
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.documentElement.hasAttribute("data-present")).toBe(true);
    act(() => setPresent(false));
  });

  it("sự cố đang firing chuyển sang hết firing thì báo 'Đã khắc phục'", async () => {
    const state = setup([base]);
    setAudioSettings({ sound: true });
    const push = vi.spyOn(announcer, "push").mockImplementation(() => undefined);
    setPresent(true);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<App />);
    await screen.findByText("ĐANG CÓ SỰ CỐ: 1");
    state.items = [inc({ firing: false })];
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(push).toHaveBeenCalledWith({ tone: "resolved", text: "Đã khắc phục. Nginx Down trên máy web.", kind: "other" });
    vi.useRealTimers();
    act(() => setPresent(false));
  });
});
