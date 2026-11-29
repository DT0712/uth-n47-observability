// Menu âm báo trên dải trạng thái NOC: bật/tắt âm, giọng đọc, âm lượng, nhắc lại sự cố nghiêm trọng, phát thử.
import { Play, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { playTest, setAudioSettings, unlockAudio, useAudioSettings, useVietnameseVoice } from "../noc/audio";

export function AudioMenu() {
  const s = useAudioSettings();
  const voice = useVietnameseVoice();
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const test = async () => {
    setTesting(true);
    try {
      await playTest();
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="audio-menu" ref={box}>
      <button className={`noc-btn${s.sound ? " on" : ""}`} aria-haspopup="dialog" aria-expanded={open}
              onClick={() => { unlockAudio(); setOpen((o) => !o); }} title="Cài đặt âm báo">
        {s.sound ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />}Âm báo
      </button>
      {open && (
        <div className="audio-pop" role="dialog" aria-label="Cài đặt âm báo">
          <label className="audio-row">
            <input type="checkbox" checked={s.sound} onChange={(e) => { unlockAudio(); setAudioSettings({ sound: e.target.checked }); }} />
            <span>Phát âm báo khi có sự cố mới hoặc hết sự cố</span>
          </label>
          <label className={`audio-row${voice ? "" : " disabled"}`}>
            <input type="checkbox" checked={s.voice && !!voice} disabled={!voice}
                   onChange={(e) => setAudioSettings({ voice: e.target.checked })} />
            <span>Đọc thành lời (tiếng Việt)</span>
          </label>
          <p className="audio-voice">
            {voice ? <>Giọng: <b>{voice.name}</b></> : "Máy này không có giọng tiếng Việt: chỉ phát âm báo."}
          </p>
          <label className="audio-volume">
            <span>Âm lượng</span>
            <input type="range" min={0} max={100} step={5} value={Math.round(s.volume * 100)} aria-label="Âm lượng"
                   onChange={(e) => setAudioSettings({ volume: Number(e.target.value) / 100 })} />
            <output>{Math.round(s.volume * 100)}%</output>
          </label>
          <label className="audio-row">
            <input type="checkbox" checked={s.remind} onChange={(e) => setAudioSettings({ remind: e.target.checked })} />
            <span>Nhắc lại sự cố nghiêm trọng chưa xác nhận mỗi 60 giây</span>
          </label>
          <div className="audio-foot">
            <small>Lưu trên trình duyệt này</small>
            <button className="btn btn-primary btn-sm" onClick={() => void test()} disabled={testing}>
              <Play size={14} aria-hidden="true" />{testing ? "Đang phát…" : "Phát thử"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
