"use client";

import useSWR from "swr";
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import Field, { inputClass } from "@/components/common/Field";
import { fetcher } from "@/lib/client";
import {
  INDIAN_TRUCK_NUMBER_MESSAGE,
  filterTruckNumbersByPrefix,
  isValidIndianTruckNumber,
  normalizeTruckNumber,
  truckKeyboardMode,
  truckKeyboardSection,
  TruckKeyboardMode,
  TruckKeyboardSection
} from "@/lib/vehicleRegistration";

export default function TruckNumberField({
  value,
  onChange,
  stackCardId,
  disabled = false
}: {
  value: string;
  onChange: (value: string) => void;
  stackCardId?: string;
  disabled?: boolean;
}) {
  const suggestionsKey = stackCardId
    ? `/api/transactions?view=truck-suggestions&stackCardId=${encodeURIComponent(stackCardId)}`
    : null;
  const { data } = useSWR<{ items: string[] }>(suggestionsKey, fetcher, {
    revalidateOnFocus: true,
    revalidateOnMount: true,
    dedupingInterval: 0
  });
  const [activeIndex, setActiveIndex] = useState(-1);
  const [focused, setFocused] = useState(false);
  const normalized = normalizeTruckNumber(value);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cursorRef = useRef(normalized.length);
  const manualKeyboardRef = useRef<{ section: TruckKeyboardSection; mode: TruckKeyboardMode } | null>(null);
  const [inputMode, setInputMode] = useState<"text" | "numeric">(
    truckKeyboardMode(normalized, normalized.length)
  );

  function applyCursorKeyboard(cursor: number) {
    cursorRef.current = cursor;
    const section = truckKeyboardSection(normalized, cursor);
    if (manualKeyboardRef.current?.section === section) {
      setInputMode(manualKeyboardRef.current.mode);
      return;
    }
    manualKeyboardRef.current = null;
    setInputMode(truckKeyboardMode(normalized, cursor));
  }

  function applyValueKeyboard(nextValue: string, cursor: number) {
    cursorRef.current = cursor;
    const section = truckKeyboardSection(nextValue, cursor);
    if (manualKeyboardRef.current && manualKeyboardRef.current.section !== section) {
      manualKeyboardRef.current = null;
    }
    setInputMode(manualKeyboardRef.current?.mode || truckKeyboardMode(nextValue, cursor));
  }
  const suggestions = useMemo(() => {
    if (!focused || !normalized || disabled) return [];
    return filterTruckNumbersByPrefix(data?.items || [], normalized).slice(0, 8);
  }, [data?.items, disabled, focused, normalized]);

  useEffect(() => {
    setActiveIndex(-1);
  }, [normalized, stackCardId]);

  function selectSuggestion(truckNo: string) {
    onChange(truckNo);
    manualKeyboardRef.current = null;
    cursorRef.current = truckNo.length;
    setInputMode(truckKeyboardMode(truckNo, truckNo.length));
    setActiveIndex(-1);
    setFocused(false);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!suggestions.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(current => (current + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(current => current <= 0 ? suggestions.length - 1 : current - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      selectSuggestion(suggestions[activeIndex >= 0 ? activeIndex : 0]);
    } else if (event.key === "Tab") {
      event.preventDefault();
      selectSuggestion(suggestions[activeIndex >= 0 ? activeIndex : 0]);
      const form = event.currentTarget.form;
      const input = event.currentTarget;
      if (form) {
        window.setTimeout(() => {
          const controls = Array.from(form.elements).filter((element): element is HTMLElement =>
            element instanceof HTMLElement &&
            !element.hasAttribute("disabled") &&
            (element instanceof HTMLInputElement ||
              element instanceof HTMLSelectElement ||
              element instanceof HTMLButtonElement)
          );
          const currentIndex = controls.indexOf(input);
          const next = controls[currentIndex + 1];
          next?.focus();
        }, 0);
      }
    }
  }

  const invalid = Boolean(normalized) && !isValidIndianTruckNumber(normalized);
  function switchKeyboard() {
    const cursor = inputRef.current?.selectionStart ?? cursorRef.current;
    const section = truckKeyboardSection(normalized, cursor);
    const nextMode: TruckKeyboardMode = inputMode === "text" ? "numeric" : "text";
    manualKeyboardRef.current = { section, mode: nextMode };
    setInputMode(nextMode);
    window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
      inputRef.current?.setSelectionRange(cursor, cursor);
    });
  }
  return (
    <Field label="Truck No.">
      <div className="relative">
        <div className="flex gap-2">
          <input
            ref={inputRef}
            disabled={disabled}
            value={value}
            inputMode={inputMode}
            role="combobox"
            aria-expanded={suggestions.length > 0}
            aria-controls="truck-number-suggestions"
            aria-activedescendant={activeIndex >= 0 ? `truck-number-option-${activeIndex}` : undefined}
            aria-invalid={invalid}
            onFocus={event => {
              setFocused(true);
              applyCursorKeyboard(event.currentTarget.selectionStart ?? normalized.length);
            }}
            onBlur={() => window.setTimeout(() => setFocused(false), 120)}
            onKeyDown={handleKeyDown}
            onClick={event => applyCursorKeyboard(event.currentTarget.selectionStart ?? normalized.length)}
            onKeyUp={event => applyCursorKeyboard(event.currentTarget.selectionStart ?? normalized.length)}
            onSelect={event => applyCursorKeyboard(event.currentTarget.selectionStart ?? normalized.length)}
            onChange={event => {
              setActiveIndex(-1);
              event.currentTarget.setCustomValidity("");
              const nextValue = normalizeTruckNumber(event.target.value);
              const cursor = event.target.selectionStart ?? nextValue.length;
              applyValueKeyboard(nextValue, cursor);
              onChange(nextValue);
            }}
            onInvalid={event => event.currentTarget.setCustomValidity(
              invalid ? INDIAN_TRUCK_NUMBER_MESSAGE : ""
            )}
            className={`min-w-0 flex-1 ${inputClass} disabled:bg-slate-100 disabled:text-slate-400`}
          />
          <button
            type="button"
            disabled={disabled}
            onMouseDown={event => event.preventDefault()}
            onClick={switchKeyboard}
            className="h-11 shrink-0 rounded-xl border border-line bg-white px-2 text-[10px] font-bold text-forest disabled:cursor-not-allowed disabled:opacity-50"
            aria-label="Switch truck number keyboard: ABC or 123"
          >
            ABC / 123
          </button>
        </div>
        {suggestions.length > 0 && (
          <div
            id="truck-number-suggestions"
            role="listbox"
            className="absolute z-50 mt-1 max-h-52 w-full overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-lg"
          >
            {suggestions.map((truckNo, index) => (
              <button
                id={`truck-number-option-${index}`}
                role="option"
                aria-selected={activeIndex === index}
                type="button"
                key={truckNo}
                onMouseDown={event => event.preventDefault()}
                onClick={() => selectSuggestion(truckNo)}
                className={`block min-h-10 w-full rounded-lg px-3 text-left text-sm ${
                  activeIndex === index ? "bg-emerald-50 text-forest" : "text-ink hover:bg-canvas"
                }`}
              >
                {truckNo}
              </button>
            ))}
          </div>
        )}
      </div>
      {invalid && (
        <p role="alert" className="mt-1 text-xs text-red-600">{INDIAN_TRUCK_NUMBER_MESSAGE}</p>
      )}
    </Field>
  );
}
