"use client";

import { FormEvent, ReactNode } from "react";
import { isUppercaseTextExempt, uppercaseTextKeepingSelection } from "@/lib/uppercaseText";

type TextControl = HTMLInputElement | HTMLTextAreaElement;

function isTextControl(target: EventTarget | null): target is TextControl {
  return target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement && target.type === "text");
}

function isExempt(target: TextControl) {
  const identity = [
    target.name,
    target.id,
    target.getAttribute("aria-label") || "",
    target.getAttribute("placeholder") || "",
    target.autocomplete
  ].join(" ");
  return target.readOnly || target.disabled ||
    isUppercaseTextExempt(identity, target.inputMode, target.getAttribute("data-uppercase") || "");
}

export default function UppercaseTextBoundary({ children }: { children: ReactNode }) {
  function uppercaseInput(event: FormEvent<HTMLDivElement>) {
    const target = event.target;
    if (!isTextControl(target) || isExempt(target)) return;

    const { selectionStart, selectionEnd, selectionDirection } = target;
    const uppercase = uppercaseTextKeepingSelection(target.value, selectionStart, selectionEnd);
    if (target.value === uppercase.value) return;

    target.value = uppercase.value;
    if (uppercase.start !== null && uppercase.end !== null) {
      target.setSelectionRange(uppercase.start, uppercase.end, selectionDirection || undefined);
    }
  }

  return <div onInputCapture={uppercaseInput}>{children}</div>;
}
