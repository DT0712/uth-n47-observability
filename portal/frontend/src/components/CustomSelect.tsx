// Hộp chọn tùy biến thay cho <select> mặc định: đồng bộ Light/Dark Mode, chiều cao 34px, bo góc 8px và hỗ trợ bàn phím.
import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface CustomSelectOption {
  value: string | number;
  label: string;
  disabled?: boolean;
}

export interface CustomSelectProps {
  id?: string;
  name?: string;
  value: string | number;
  onChange: (value: string) => void;
  options: (CustomSelectOption | string)[];
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
  disabled?: boolean;
  style?: React.CSSProperties;
}

export function CustomSelect({
  id,
  name,
  value,
  onChange,
  options,
  placeholder,
  className = "range-select",
  "aria-label": ariaLabel,
  disabled = false,
  style,
}: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const normalizedOptions: CustomSelectOption[] = options.map((opt) =>
    typeof opt === "string" ? { value: opt, label: opt } : opt
  );

  const stringVal = String(value ?? "");
  const selectedOpt = normalizedOptions.find((opt) => String(opt.value) === stringVal);
  const displayLabel = selectedOpt ? selectedOpt.label : (placeholder || (normalizedOptions[0]?.label ?? ""));

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [isOpen]);

  const handleSelect = (val: string | number) => {
    onChange(String(val));
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
      e.preventDefault();
      setIsOpen(true);
    } else if (e.key === "Escape") {
      setIsOpen(false);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`custom-select-container ${isOpen ? "is-open" : ""}`}
      style={style}
    >
      {/* Native select ẩn đồng bộ cho accessibility & kiểm thử tự động */}
      <select
        id={id}
        name={name}
        value={stringVal}
        onChange={(e) => onChange(e.target.value)}
        aria-label={ariaLabel}
        disabled={disabled}
        className="custom-select-native"
        tabIndex={-1}
      >
        {placeholder && (
          <option value="" disabled hidden>
            {placeholder}
          </option>
        )}
        {normalizedOptions.map((opt) => (
          <option key={String(opt.value)} value={String(opt.value)} disabled={opt.disabled}>
            {opt.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        className={`custom-select-trigger ${className} ${isOpen ? "is-active" : ""}`}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        disabled={disabled}
      >
        <span className="custom-select-label">{displayLabel}</span>
        <ChevronDown size={14} className="custom-select-chevron" strokeWidth={1.65} aria-hidden="true" />
      </button>

      {isOpen && (
        <div className="custom-select-menu" role="listbox">
          {normalizedOptions.map((opt) => {
            const isSelected = String(opt.value) === stringVal;
            return (
              <button
                type="button"
                key={String(opt.value)}
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                className={`custom-select-item ${isSelected ? "is-selected" : ""} ${opt.disabled ? "is-disabled" : ""}`}
                onClick={() => {
                  if (!opt.disabled) handleSelect(opt.value);
                }}
              >
                <span className="custom-select-item-text">{opt.label}</span>
                {isSelected && <Check size={14} className="custom-select-check" strokeWidth={2} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
