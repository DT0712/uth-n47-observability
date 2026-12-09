// Hộp chọn tùy biến thay cho <select> mặc định: đồng bộ Light/Dark, hỗ trợ điều hướng bàn phím đầy đủ.
import React, { useEffect, useMemo, useRef, useState } from "react";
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
  alignRight?: boolean;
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
  alignRight = false,
  style,
}: CustomSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const normalizedOptions = useMemo<CustomSelectOption[]>(
    () => options.map((opt) => (typeof opt === "string" ? { value: opt, label: opt } : opt)),
    [options],
  );

  const stringVal = String(value ?? "");
  const selectedIndex = normalizedOptions.findIndex((opt) => String(opt.value) === stringVal);
  const selectedOpt = selectedIndex >= 0 ? normalizedOptions[selectedIndex] : undefined;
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

  const moveIndex = (from: number, step: 1 | -1): number => {
    if (normalizedOptions.length === 0) return -1;
    for (let k = 1; k <= normalizedOptions.length; k++) {
      const idx = (from + step * k + normalizedOptions.length) % normalizedOptions.length;
      if (!normalizedOptions[idx].disabled) return idx;
    }
    return -1;
  };

  const openMenu = (startFromEnd = false) => {
    if (disabled) return;
    setIsOpen(true);
    if (selectedIndex >= 0 && !normalizedOptions[selectedIndex].disabled) {
      setActiveIndex(selectedIndex);
    } else {
      setActiveIndex(moveIndex(startFromEnd ? 0 : -1, startFromEnd ? -1 : 1));
    }
  };

  const handleSelect = (val: string | number) => {
    onChange(String(val));
    setIsOpen(false);
    triggerRef.current?.focus();
  };

  const handleContainerKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (e.key === "Escape" && isOpen) {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      triggerRef.current?.focus();
      return;
    }
    if (e.key === "Tab" && isOpen) {
      setIsOpen(false);
      return;
    }
    if (!isOpen) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        openMenu(e.key === "ArrowUp");
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => moveIndex(prev < 0 ? -1 : prev, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => moveIndex(prev < 0 ? 0 : prev, -1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(moveIndex(-1, 1));
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(moveIndex(0, -1));
    } else if ((e.key === "Enter" || e.key === " ") && activeIndex >= 0) {
      const opt = normalizedOptions[activeIndex];
      if (opt && !opt.disabled) {
        e.preventDefault();
        handleSelect(opt.value);
      }
    }
  };

  return (
    <div
      ref={containerRef}
      className={`custom-select-container ${isOpen ? "is-open" : ""}`}
      style={style}
      onKeyDown={handleContainerKeyDown}
    >
      {/* Native select đồng bộ cho form và test tự động */}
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
        ref={triggerRef}
        type="button"
        className={`custom-select-trigger ${className} ${isOpen ? "is-active" : ""}`}
        onClick={() => (!disabled && (isOpen ? setIsOpen(false) : openMenu()))}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        disabled={disabled}
      >
        <span className="custom-select-label">{displayLabel}</span>
        <ChevronDown size={14} className="custom-select-chevron" strokeWidth={1.5} aria-hidden="true" />
      </button>

      {isOpen && (
        <div className={`custom-select-menu${alignRight ? " align-right" : ""}`} role="listbox" aria-label={ariaLabel}>
          {normalizedOptions.length === 0 ? (
            <div className="custom-select-empty">Không có lựa chọn</div>
          ) : normalizedOptions.map((opt, idx) => {
            const isSelected = String(opt.value) === stringVal;
            const isActive = idx === activeIndex;
            return (
              <button
                type="button"
                key={String(opt.value)}
                role="option"
                aria-selected={isSelected}
                disabled={opt.disabled}
                className={`custom-select-item ${isSelected ? "is-selected" : ""} ${isActive ? "is-active" : ""} ${opt.disabled ? "is-disabled" : ""}`}
                onMouseEnter={() => !opt.disabled && setActiveIndex(idx)}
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