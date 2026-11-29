// Hình minh họa nửa trái trang đăng nhập (tự vẽ): màn hình theo dõi có biểu đồ nhịp, tủ máy chủ có đèn trạng thái,
// chuông cảnh báo. Nét trắng mờ trên nền xanh ngọc; đèn đỏ nhấp nháy nhẹ (tắt khi giảm chuyển động).
export function LoginIllustration() {
  return (
    <svg className="login-illus" viewBox="0 0 320 230" role="img" aria-label="Minh họa: màn hình giám sát và tủ máy chủ">
      <ellipse cx="160" cy="212" rx="140" ry="10" fill="#042f2e" opacity="0.25" />

      {/* Màn hình theo dõi */}
      <rect x="18" y="26" width="200" height="140" rx="12" fill="#ffffff" fillOpacity="0.12" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.5" />
      <circle cx="32" cy="40" r="3" fill="#ffffff" fillOpacity="0.6" />
      <circle cx="42" cy="40" r="3" fill="#ffffff" fillOpacity="0.4" />
      <circle cx="52" cy="40" r="3" fill="#ffffff" fillOpacity="0.25" />
      <rect x="32" y="54" width="52" height="22" rx="5" fill="#ffffff" fillOpacity="0.16" />
      <rect x="92" y="54" width="52" height="22" rx="5" fill="#ffffff" fillOpacity="0.16" />
      <rect x="152" y="54" width="52" height="22" rx="5" fill="#fbbf24" fillOpacity="0.35" />
      <rect x="38" y="61" width="22" height="4" rx="2" fill="#ffffff" fillOpacity="0.7" />
      <rect x="98" y="61" width="28" height="4" rx="2" fill="#ffffff" fillOpacity="0.7" />
      <rect x="158" y="61" width="18" height="4" rx="2" fill="#ffffff" fillOpacity="0.85" />
      <rect x="38" y="68" width="34" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.35" />
      <rect x="98" y="68" width="20" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.35" />
      <rect x="158" y="68" width="30" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.45" />
      <g stroke="#ffffff" strokeOpacity="0.14" strokeWidth="1">
        <line x1="32" y1="96" x2="204" y2="96" />
        <line x1="32" y1="120" x2="204" y2="120" />
        <line x1="32" y1="144" x2="204" y2="144" />
      </g>
      <line x1="32" y1="106" x2="204" y2="106" stroke="#fca5a5" strokeOpacity="0.8" strokeWidth="1.2" strokeDasharray="4 4" />
      <polyline points="32,136 56,136 66,122 78,148 92,98 104,130 118,124 134,124 146,112 160,130 176,126 190,132 204,128"
                fill="none" stroke="#99f6e4" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="92" cy="98" r="4" fill="#fbbf24" />
      <rect x="98" y="166" width="40" height="14" fill="#ffffff" fillOpacity="0.18" />
      <rect x="78" y="180" width="80" height="6" rx="3" fill="#ffffff" fillOpacity="0.3" />

      {/* Chuông cảnh báo */}
      <circle cx="214" cy="28" r="16" fill="#fbbf24" />
      <path d="M214 18c-4.4 0-7 3.2-7 7.2v4.3l-2.4 3.2h18.8l-2.4-3.2v-4.3c0-4-2.6-7.2-7-7.2z" fill="#134e4a" />
      <circle cx="214" cy="35.5" r="2.3" fill="#134e4a" />

      {/* Đường nối màn hình - tủ máy */}
      <path d="M218 112 H 238" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" strokeDasharray="3 4" />
      <path d="M218 150 C 228 150, 228 168, 238 168" fill="none" stroke="#ffffff" strokeOpacity="0.6" strokeWidth="1.5" strokeDasharray="3 4" />

      {/* Tủ máy chủ */}
      <rect x="238" y="46" width="66" height="158" rx="10" fill="#ffffff" fillOpacity="0.14" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.5" />
      {[56, 92, 128, 164].map((y, i) => (
        <g key={y}>
          <rect x="246" y={y} width="50" height="28" rx="5" fill="#ffffff" fillOpacity="0.16" />
          <circle cx="256" cy={y + 14} r="3.6" className={i === 3 ? "led-alert" : undefined}
                  fill={["#4ade80", "#4ade80", "#facc15", "#f87171"][i]} />
          <rect x="266" y={y + 9} width="22" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.5" />
          <rect x="266" y={y + 16} width="14" height="3" rx="1.5" fill="#ffffff" fillOpacity="0.3" />
        </g>
      ))}
    </svg>
  );
}
