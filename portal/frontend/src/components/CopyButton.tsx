// Nút sao chép giá trị nhanh (IP, nhãn Prometheus, lệnh xử lý).
import { Check, Copy } from "lucide-react";
import { useState } from "react";

export function CopyButton({ value, label, className = "copy-inline-btn" }: { value: string; label: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      className={className}
      onClick={copy}
      aria-label={`Sao chép ${label}`}
      title={copied ? "Đã sao chép" : `Sao chép ${label}`}
    >
      {copied ? <Check size={13} strokeWidth={1.75} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.5} aria-hidden="true" />}
    </button>
  );
}