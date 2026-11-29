// Hình minh họa nửa trái trang đăng nhập — tự vẽ, phong cách phẳng: trung tâm giám sát máy chủ.
//   Giữa: màn hình lớn có dashboard (ô KPI, biểu đồ đường có ngưỡng nét đứt, biểu đồ cột).
//   Trái: tủ rack có đèn LED, đám mây. Phải: nhân viên đứng chỉ tay vào màn hình. Dưới: nhân viên ngồi trước laptop.
//   Thẻ nổi: CPU 42%, RAM 38%, cảnh báo NginxDown (đỏ), chuông, "Đã khắc phục" (xanh).
// Chuyển động (login.css): chuông rung, LED nhấp nháy, đường biểu đồ tự vẽ lúc tải, thẻ trôi lên xuống chậm;
// tắt hết khi prefers-reduced-motion. Màu theo bảng màu trang đăng nhập: xanh ngọc, vàng, cam, trắng.
const SKIN = "#f6c9a8";
const SKIN_SHADE = "#e3a983";
const HAIR = "#1f2a30";
const NAVY = "#0f3b38";

function Led({ cx, cy, color, delay }: { cx: number; cy: number; color: string; delay: number }) {
  return <circle className="li-led" cx={cx} cy={cy} r="2.2" fill={color} style={{ animationDelay: `${delay}s` }} />;
}

function FloatCard({ x, y, delay, children }: { x: number; y: number; delay: number; children: React.ReactNode }) {
  // Vị trí ở nhóm ngoài (thuộc tính transform), chuyển động ở nhóm trong (CSS transform) để không đè lên nhau
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="li-float" style={{ animationDelay: `${delay}s` }}>{children}</g>
    </g>
  );
}

function MetricCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <>
      <rect x="2" y="3" width="76" height="30" rx="8" fill="#042f2e" opacity="0.18" />
      <rect width="76" height="30" rx="8" fill="#ffffff" />
      <rect x="7" y="7" width="16" height="16" rx="4" fill={color} />
      <rect x="11" y="11" width="8" height="8" rx="1.5" fill="none" stroke="#ffffff" strokeWidth="1.6" />
      <text x="29" y="13" fontSize="7.5" fill="#5b6b6a" fontWeight="600">{label}</text>
      <text x="29" y="24.5" fontSize="11" fill="#12302d" fontWeight="800">{value}</text>
    </>
  );
}

export function LoginIllustration() {
  return (
    <svg className="login-illus" viewBox="0 0 400 300" role="img" fontFamily="Inter, system-ui, sans-serif"
         aria-label="Minh họa: trung tâm giám sát với màn hình dashboard, tủ máy chủ và hai nhân viên vận hành">
      {/* nền: khối blob xanh ngọc nhạt + chấm, hình thoi, hình tròn vàng/cam */}
      <path d="M40 72 C70 22 160 10 232 22 C312 34 392 52 393 132 C394 204 360 270 280 285 C200 298 90 296 44 260 C4 228 10 122 40 72 Z"
            fill="#5eead4" opacity="0.2" />
      <g fill="#ffffff" opacity="0.5">
        {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => <circle key={`${r}${c}`} cx={366 + c * 9} cy={150 + r * 9} r="1.6" />))}
        {[0, 1, 2, 3].map((c) => <circle key={c} cx={116 + c * 9} cy={290} r="1.4" />)}
      </g>
      <rect x="372" y="20" width="8" height="8" fill="#fde047" transform="rotate(45 376 24)" />
      <rect x="6" y="276" width="7" height="7" fill="#fbbf24" transform="rotate(45 9.5 279.5)" />
      <rect x="236" y="190" width="5" height="5" fill="#fde68a" transform="rotate(45 238.5 192.5)" />
      <circle cx="392" cy="214" r="6" fill="#fbbf24" />
      <circle cx="98" cy="286" r="5" fill="#fb923c" />
      <circle cx="244" cy="10" r="4" fill="#fde68a" />
      <circle cx="8" cy="92" r="4" fill="#fb923c" />

      {/* sàn */}
      <ellipse cx="200" cy="264" rx="188" ry="7" fill="#042f2e" opacity="0.2" />

      {/* đám mây nối xuống tủ rack */}
      <path d="M30 64 a13 13 0 0 1 1 -26 a18 18 0 0 1 34 -5 a13 13 0 0 1 11 31 z" fill="#ffffff" opacity="0.95" />
      <path d="M46 56 v-11 m-5 5 l5 -5 l5 5" fill="none" stroke="#0d9488" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="46" y1="66" x2="46" y2="94" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.5" strokeDasharray="3 3" />

      {/* tủ rack máy chủ */}
      <rect x="18" y="95" width="56" height="8" rx="3" fill={NAVY} />
      <rect x="22" y="100" width="48" height="162" rx="5" fill="#134e4a" />
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const y = 108 + i * 25;
        const colors = ["#4ade80", "#4ade80", "#fbbf24", "#4ade80", "#f87171", "#4ade80"];
        return (
          <g key={i}>
            <rect x="28" y={y} width="36" height="20" rx="3" fill={NAVY} />
            <rect x="33" y={y + 7} width="15" height="2" rx="1" fill="#2dd4bf" opacity="0.45" />
            <rect x="33" y={y + 12} width="11" height="2" rx="1" fill="#2dd4bf" opacity="0.3" />
            <Led cx={56} cy={y + 7} color={colors[i]} delay={i * 0.37} />
            <Led cx={56} cy={y + 13} color="#4ade80" delay={i * 0.53 + 0.2} />
          </g>
        );
      })}

      {/* màn hình lớn + dashboard */}
      <rect x="187" y="158" width="16" height="20" fill={NAVY} />
      <rect x="163" y="175" width="64" height="6" rx="3" fill={NAVY} />
      <rect x="100" y="40" width="190" height="120" rx="10" fill={NAVY} />
      <rect x="106" y="46" width="178" height="108" rx="6" fill="#ffffff" />
      <path d="M106 52 a6 6 0 0 1 6 -6 h166 a6 6 0 0 1 6 6 v6 h-178 z" fill="#e6f7f4" />
      <circle cx="113" cy="52" r="2" fill="#f87171" />
      <circle cx="120" cy="52" r="2" fill="#fbbf24" />
      <circle cx="127" cy="52" r="2" fill="#4ade80" />
      {[
        { x: 112, fill: "#ccfbf1", strong: "#0d9488" },
        { x: 168, fill: "#fef3c7", strong: "#d97706" },
        { x: 224, fill: "#ffedd5", strong: "#ea580c" },
      ].map((k) => (
        <g key={k.x}>
          <rect x={k.x} y="63" width="54" height="22" rx="4" fill={k.fill} />
          <rect x={k.x + 5} y="68" width="18" height="3" rx="1.5" fill="#12302d" opacity="0.35" />
          <rect x={k.x + 5} y="74" width="28" height="6" rx="2" fill={k.strong} />
        </g>
      ))}
      <g stroke="#e2e8f0" strokeWidth="1">
        <line x1="112" y1="112" x2="210" y2="112" />
        <line x1="112" y1="128" x2="210" y2="128" />
        <line x1="112" y1="146" x2="210" y2="146" />
      </g>
      <line x1="112" y1="100" x2="210" y2="100" stroke="#ef4444" strokeWidth="1.3" strokeDasharray="4 3" />
      <path className="li-line" pathLength={1} d="M112 140 L123 134 L133 138 L145 122 L155 128 L166 110 L176 96 L186 116 L198 111 L210 118"
            fill="none" stroke="#0d9488" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle className="li-peak" cx="176" cy="96" r="3.2" fill="#ef4444" />
      <line x1="218" y1="146" x2="278" y2="146" stroke="#e2e8f0" strokeWidth="1" />
      {[30, 42, 24, 48, 36].map((h, i) => (
        <rect key={i} x={222 + i * 11} y={146 - h} width="7" height={h} rx="2"
              fill={["#14b8a6", "#fbbf24", "#14b8a6", "#fb923c", "#5eead4"][i]} />
      ))}

      {/* nhân viên ngồi trước laptop */}
      <rect x="171" y="196" width="48" height="50" rx="10" fill="#0d9488" />
      <path d="M175 240 V222 Q175 206 195 206 Q215 206 215 222 V240 Z" fill="#fb923c" />
      <rect x="191" y="197" width="8" height="10" fill={SKIN_SHADE} />
      <circle cx="195" cy="190" r="12" fill={SKIN} />
      <path d="M183 190 A12 12 0 0 1 207 188 Q203 180 195 180 Q186 180 183 190 Z" fill={HAIR} />
      <circle cx="207" cy="183" r="5" fill={HAIR} />
      <rect x="120" y="240" width="150" height="7" rx="3" fill="#ffffff" />
      <rect x="130" y="247" width="5" height="15" fill="#ffffff" opacity="0.6" />
      <rect x="255" y="247" width="5" height="15" fill="#ffffff" opacity="0.6" />
      <rect x="172" y="213" width="46" height="27" rx="3" fill="#e2e8f0" />
      <circle cx="195" cy="226.5" r="3.2" fill="#94a3b8" />
      <rect x="240" y="229" width="10" height="11" rx="2" fill="#fbbf24" />
      <path d="M250 232 h2.5 a3 3 0 0 1 0 6 H250" fill="none" stroke="#fbbf24" strokeWidth="1.6" />

      {/* nhân viên đứng chỉ tay vào màn hình */}
      <rect x="324" y="186" width="10" height="74" rx="4" fill="#134e4a" />
      <rect x="337" y="186" width="10" height="74" rx="4" fill="#134e4a" />
      <ellipse cx="325" cy="262" rx="8" ry="3.5" fill={HAIR} />
      <ellipse cx="344" cy="262" rx="8" ry="3.5" fill={HAIR} />
      <rect x="344" y="130" width="9" height="50" rx="4.5" fill="#f59e0b" />
      <rect x="320" y="122" width="32" height="70" rx="12" fill="#fbbf24" />
      <rect x="331" y="113" width="9" height="11" fill={SKIN_SHADE} />
      <circle cx="336" cy="104" r="12" fill={SKIN} />
      <path d="M324 104 A12 12 0 0 1 348 101 L348 110 Q345 97 331 99 Q326 100 324 104 Z" fill={HAIR} />
      <line x1="326" y1="132" x2="311" y2="120" stroke="#fbbf24" strokeWidth="9" strokeLinecap="round" />
      <line x1="311" y1="120" x2="297" y2="105" stroke={SKIN} strokeWidth="7" strokeLinecap="round" />
      <line x1="297" y1="105" x2="291" y2="99" stroke={SKIN} strokeWidth="3" strokeLinecap="round" />

      {/* chuông cảnh báo */}
      <g transform="translate(74 116)">
        <g className="li-bell">
          <path d="M11 3 C5 3 3 8 3 13 V19 L0 23 H22 L19 19 V13 C19 8 17 3 11 3 Z" fill="#fbbf24" />
          <circle cx="11" cy="26" r="3" fill="#f59e0b" />
          <rect x="9.5" y="0" width="3" height="4" rx="1.5" fill="#f59e0b" />
          <circle cx="19" cy="5" r="4" fill="#ef4444" stroke="#ffffff" strokeWidth="1.2" />
        </g>
      </g>

      {/* thẻ nổi */}
      <FloatCard x={150} y={4} delay={0}><MetricCard label="CPU" value="42%" color="#14b8a6" /></FloatCard>
      <FloatCard x={316} y={50} delay={1.4}><MetricCard label="RAM" value="38%" color="#f59e0b" /></FloatCard>
      <FloatCard x={74} y={176} delay={0.7}>
        <rect x="2" y="3" width="98" height="32" rx="8" fill="#7f1d1d" opacity="0.25" />
        <rect width="98" height="32" rx="8" fill="#ef4444" />
        <path d="M14 8 L22 23 H6 Z" fill="#ffffff" />
        <rect x="13.2" y="12.5" width="1.6" height="5.5" rx="0.8" fill="#ef4444" />
        <circle cx="14" cy="20.3" r="1" fill="#ffffff" />
        <text x="28" y="15" fontSize="10" fontWeight="800" fill="#ffffff">NginxDown</text>
        <text x="28" y="25.5" fontSize="7" fill="#fee2e2">web · nghiêm trọng</text>
      </FloatCard>
      <FloatCard x={270} y={268} delay={2.1}>
        <rect x="2" y="3" width="108" height="24" rx="12" fill="#042f2e" opacity="0.18" />
        <rect width="108" height="24" rx="12" fill="#ffffff" />
        <circle cx="13" cy="12" r="8" fill="#22c55e" />
        <path d="M9.2 12.2 L12 15 L16.8 9.4" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <text x="27" y="15.5" fontSize="9" fontWeight="700" fill="#15803d">Đã khắc phục</text>
      </FloatCard>
    </svg>
  );
}
