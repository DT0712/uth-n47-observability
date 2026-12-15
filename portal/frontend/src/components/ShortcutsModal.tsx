// Hộp thoại hiển thị các phím tắt thao tác nhanh cho kỹ sư trực ca.
import { useEffect } from "react";
import { X, Keyboard } from "lucide-react";
import { EMERGENCY_KEYS } from "../hooks/useGlobalShortcuts";

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function ShortcutsModal({ isOpen, onClose }: ShortcutsModalProps) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        onClose();
      }
    }
    if (isOpen) {
      window.addEventListener("keydown", handleKeyDown);
      return () => window.removeEventListener("keydown", handleKeyDown);
    }
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="dialog-backdrop" onClick={onClose} role="presentation">
      <div
        className="dialog shortcuts-dialog"
        role="dialog"
        aria-labelledby="shortcuts-title"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-header-row">
          <div className="dialog-title-with-icon">
            <Keyboard size={18} className="dialog-icon" />
            <h2 id="shortcuts-title">Phím tắt nhanh</h2>
          </div>
          <button
            type="button"
            className="icon-btn-ghost"
            onClick={onClose}
            aria-label="Đóng"
          >
            <X size={16} />
          </button>
        </div>

        <p className="dialog-desc">
          Các phím tắt hỗ trợ thao tác nhanh cho kỹ sư trực ca trên toàn hệ thống:
        </p>

        <div className="shortcuts-list">
          <div className="shortcut-item">
            <span>Làm mới dữ liệu trang hiện tại</span>
            <kbd className="kbd-key">R</kbd>
          </div>
          <div className="shortcut-item">
            <span>Chuyển đổi giao diện Sáng / Tối (Dark mode)</span>
            <kbd className="kbd-key">T</kbd>
          </div>
          <div className="shortcut-item">
            <span>Thu gọn / Mở rộng thanh điều hướng bên trái</span>
            <kbd className="kbd-key">S</kbd>
          </div>
          <div className="shortcut-item">
            <span>Dừng khẩn cấp mọi kịch bản lỗi (chỉ admin, có hỏi xác nhận; không nhận khi đang ở ô nhập hoặc ô chọn)</span>
            <kbd className="kbd-key">{EMERGENCY_KEYS}</kbd>
          </div>
          <div className="shortcut-item">
            <span>Đóng hộp thoại, menu hoặc hủy lựa chọn</span>
            <kbd className="kbd-key">Esc</kbd>
          </div>
          <div className="shortcut-item">
            <span>Mở bảng hướng dẫn phím tắt</span>
            <kbd className="kbd-key">?</kbd>
          </div>
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Đã hiểu
          </button>
        </div>
      </div>
    </div>
  );
}
