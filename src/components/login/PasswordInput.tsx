"use client";

import { KeyboardEvent, useState } from "react";
import { Eye, EyeOff, LockKeyhole } from "lucide-react";

type Props = {
  disabled: boolean;
  onCapsLockChange: (enabled: boolean) => void;
};

export default function PasswordInput({ disabled, onCapsLockChange }: Props) {
  const [visible, setVisible] = useState(false);
  function reportCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    onCapsLockChange(event.getModifierState("CapsLock"));
  }

  return <>
    <label htmlFor="password" className="sikka-login-label">Password</label>
    <div className="sikka-login-input-wrap">
      <LockKeyhole aria-hidden="true" size={18} className="sikka-login-input-icon"/>
      <input
        id="password"
        name="password"
        type={visible ? "text" : "password"}
        required
        autoComplete="current-password"
        placeholder="Enter your password."
        disabled={disabled}
        onKeyDown={reportCapsLock}
        onKeyUp={reportCapsLock}
        onBlur={() => onCapsLockChange(false)}
        className="sikka-login-input sikka-login-password-input"
        aria-label="Password"
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        onClick={() => setVisible(value => !value)}
        className="sikka-login-eye-button"
      >{visible ? <EyeOff size={19} aria-hidden="true"/> : <Eye size={19} aria-hidden="true"/>}</button>
    </div>
  </>;
}
