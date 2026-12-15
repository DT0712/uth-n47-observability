// Bảng thuật ngữ và nút "?" giải thích chỉ số, dùng chung cho mọi trang kịch bản lỗi.
// Khác với thuộc tính title: mở được bằng chuột, bàn phím (Tab tới) và chạm; rê được vào nội dung; Esc để đóng (WCAG 1.4.13).
// Nội dung gắn vào <body> với vị trí cố định nên không bị khung cuộn của bảng cắt mất.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export const TERMS = {
  t0: ["T0 (lúc gây lỗi)", "Thời điểm lỗi bắt đầu trên VM, do VM báo về và đã trừ phần lệch đồng hồ giữa VM với monitor. Mọi khoảng thời gian của lần chạy tính từ mốc này."],
  t1: ["T1 (lúc nhận cảnh báo)", "Thời điểm portal nhận được thông báo của cảnh báo từ Alertmanager, theo đồng hồ monitor. Cột \"Sau\" là T1 − T0."],
  detection: ["Thời gian phát hiện", "T1 của cảnh báo gốc trừ T0. Gồm thời gian chờ scrape số liệu, chờ đánh giá luật, thời gian \"for\" của luật và thời gian gom nhóm của Alertmanager. Càng nhỏ càng tốt."],
  first: ["Cảnh báo đầu tiên", "Từ T0 tới cảnh báo sớm nhất trong nhóm cảnh báo gốc và cảnh báo mong đợi. Có thể sớm hơn cảnh báo gốc."],
  resolved: ["Resolved sau khi gỡ", "Từ lúc gỡ lỗi trên VM tới lúc portal nhận thông báo cảnh báo gốc đã hết (resolved). Không phải thời gian khắc phục sự cố."],
  p95: ["p95 (thống kê)", "95% số lần đo có thời gian phát hiện không vượt quá giá trị này (nội suy tuyến tính). Ít mẫu thì p95 gần bằng giá trị lớn nhất, chỉ để tham khảo."],
  latency_p95: ["Latency p95", "95% số request tới demo-app được trả lời nhanh hơn giá trị này. 5% còn lại chậm hơn, vì vậy p95 cho thấy trải nghiệm xấu mà số trung bình che mất."],
  impact: ["Điểm ảnh hưởng người dùng (impact score)", "Điểm 0–100 do lab tự định nghĩa, cộng từ 5 phần: probe thành công giảm (30), lưu lượng nginx giảm (20; tính từ 20%, giảm 80% là đủ), "
    + "lỗi 5xx tăng (20; tăng bằng ngưỡng là đủ), p95 tăng (15; gấp 10 lần hoặc vượt ngưỡng là đủ), cảnh báo lan ra ngoài dự kiến (15; mỗi cảnh báo 5 điểm). "
    + "Chấm theo mức tệ nhất từ lúc gây lỗi, so với trung bình 5 phút trước đó. Tải của chính máy hay dịch vụ bị gây lỗi không tính vào điểm."],
  floor: ["Sàn điểm 70", "Khi probe thành công dưới 50% hoặc lưu lượng nginx giảm quá 80% thì điểm tối thiểu là 70 (mức cao), dù tổng các phần thấp hơn: người dùng gần như mất dịch vụ. "
    + "Tự hủy theo ảnh hưởng mặc định cũng ở 70 điểm, nên chạm sàn là tự hủy, trừ khi đặt ngưỡng cao hơn hoặc tắt."],
  mode: ["Đo và Khám phá", "Đo (measure): một lỗi, bắt đầu ngay, kết quả tính vào thống kê thời gian phát hiện và không tự hủy theo ảnh hưởng. "
    + "Khám phá (explore): nhiều bước hoặc bắt đầu sau, dùng để xem lỗi lan truyền, không tính vào thống kê và có thể tự hủy khi ảnh hưởng quá cao."],
  roles: ["Vai trò cảnh báo", "Cảnh báo gốc: cảnh báo mà kịch bản nhắm tới. Mong đợi: hệ quả đã biết trước của lỗi. Sau khi gỡ (nhiễu): chỉ xuất hiện khi hệ thống đang khôi phục. "
    + "Không liên quan: không thuộc kịch bản này."],
  eval_lag: ["Trễ đánh giá luật", "Prometheus đánh giá luật cảnh báo chậm bao nhiêu so với giờ của số liệu, đo trước khi gây lỗi. Trễ quá 1 s thì cảnh báo tới muộn do Prometheus nên lần đo không hợp lệ."],
  clock: ["Lệch đồng hồ VM", "Đồng hồ VM trừ đồng hồ monitor (trung vị 2 phút) trước khi gây lỗi. Phần lệch này đã được trừ khi tính T0; lệch quá 0,1 s thì lần đo không hợp lệ."],
  valid: ["Điều kiện đo", "Trước khi gây lỗi, portal kiểm: Prometheus đánh giá luật kịp giờ, đồng hồ VM khớp monitor, không có cảnh báo nào đang hoạt động. Không đạt thì vẫn chạy được nhưng lần chạy bị đánh dấu không hợp lệ và không vào thống kê."],
  few: ["n và \"ít mẫu\"", "n là số lần đo có cảnh báo gốc. Dưới 5 lần thì ghi \"ít mẫu\": trung bình, p95 và độ lệch chuẩn chưa đáng tin."],
} satisfies Record<string, [title: string, text: string]>;

export type TermKey = keyof typeof TERMS;
const WIDTH = 320;
const GAP = 8;
const CLOSE_MS = 150;  // đủ để rê chuột từ nút sang nội dung

export function Help({ term }: { term: TermKey }) {
  const [title, text] = TERMS[term];
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef(0);

  const show = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(true);
  }, []);
  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    setOpen(false);
  }, []);
  const hideSoon = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => document.activeElement !== btn.current && setOpen(false), CLOSE_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const place = useCallback(() => {  // dưới nút; hết chỗ thì lật lên trên, và không tràn hai bên
    if (!btn.current || !box.current) return;
    const b = btn.current.getBoundingClientRect();
    if (b.bottom < 0 || b.top > window.innerHeight) return hide();  // đã cuộn mất nút
    const h = box.current.offsetHeight;
    const w = box.current.offsetWidth || WIDTH;
    const below = b.bottom + GAP + h <= window.innerHeight;
    setPos({
      left: Math.max(GAP, Math.min(b.left + b.width / 2 - w / 2, window.innerWidth - w - GAP)),
      top: below ? b.bottom + GAP : Math.max(GAP, b.top - GAP - h),
    });
  }, [hide]);
  useLayoutEffect(() => {
    if (open) place();
    else setPos(null);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    // capture + dừng lan: Esc chỉ đóng chú giải, không đóng luôn hộp thoại hay thoát Trình chiếu
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      hide();
    };
    const onDown = (e: PointerEvent) => {
      if (!btn.current?.contains(e.target as Node) && !box.current?.contains(e.target as Node)) hide();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", place, true);  // Tab tới nút ngoài khung nhìn làm trang cuộn: dời theo, không đóng
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, hide, place]);

  return (
    <>
      <button ref={btn} type="button" className="help-btn" aria-label={`Giải thích: ${title}`} aria-describedby={open ? id : undefined}
              onClick={(e) => { e.stopPropagation(); show(); }} onFocus={show} onBlur={hide}
              onMouseEnter={show} onMouseLeave={hideSoon}>?</button>
      {open && createPortal(
        <div ref={box} id={id} role="tooltip" className="help-pop" onMouseEnter={show} onMouseLeave={hideSoon}
             style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden", left: 0, top: 0 }}>
          <b>{title}</b>
          <p>{text}</p>
        </div>, document.body)}
    </>
  );
}
