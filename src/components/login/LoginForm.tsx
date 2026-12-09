"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, UserRound } from "lucide-react";
import PasswordInput from "@/components/login/PasswordInput";

export default function LoginForm() {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [capsLock, setCapsLock] = useState(false);
  const submitting = useRef(false);

  useEffect(() => setHydrated(true), []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || busy) return;
    submitting.current = true;
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    let response: Response;
    try {
      response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: String(form.get("username") || "").trim(),
          password: String(form.get("password") || "")
        })
      });
    } catch {
      setError("Server not reachable. Please try again later.");
      submitting.current = false;
      setBusy(false);
      return;
    }

    let responseText: string;
    try {
      responseText = await response.text();
    } catch {
      setError("Server error. Please try again later.");
      submitting.current = false;
      setBusy(false);
      return;
    }

    let responseBody: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(responseText);
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        responseBody = parsed as Record<string, unknown>;
      }
    } catch {
      responseBody = null;
    }

    if (!response.ok || responseBody?.success !== true) {
      const message = response.status === 401
        ? "Invalid username or password"
        : response.status >= 500
          ? "Server error. Please try again later."
          : typeof responseBody?.message === "string"
            ? responseBody.message
            : "Server error. Please try again later.";
      setError(message);
      submitting.current = false;
      setBusy(false);
      return;
    }

    setSuccess(true);
    const redirectTo = typeof responseBody.redirectTo === "string" ? responseBody.redirectTo : "/";
    window.setTimeout(() => router.replace(redirectTo), 500);
  }

  const disabled = !hydrated || busy || success;
  return <section className="sikka-login-card" aria-labelledby="sikka-login-title">
    <header className="sikka-login-card-header">
      <img className="sikka-login-card-logo" src="/logo.jpg" alt="SIKKA logo"/>
      <div>
        <p className="sikka-login-card-kicker">Secure Enterprise Workspace</p>
        <h2 className="sikka-login-card-title" id="sikka-login-title">Welcome to SIKKA Inventory</h2>
        <p className="sikka-login-card-description">Sign in to continue to your ERP dashboard.</p>
      </div>
    </header>

    <form method="post" onSubmit={handleSubmit} className="sikka-login-form" aria-busy={disabled}>
      <div className="sikka-login-field">
        <label htmlFor="username" className="sikka-login-label">Username</label>
        <div className="sikka-login-input-wrap">
          <UserRound aria-hidden="true" size={18} className="sikka-login-input-icon"/>
          <input
            id="username"
            name="username"
            type="text"
            required
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Enter your username."
            disabled={disabled}
            className="sikka-login-input"
            aria-label="Username"
          />
        </div>
      </div>

      <div className="sikka-login-field">
        <PasswordInput disabled={disabled} onCapsLockChange={setCapsLock}/>
        {capsLock && <p className="sikka-login-caps-lock" role="status">Caps Lock is on</p>}
      </div>

      {error && <p role="alert" className="sikka-login-error">{error}</p>}

      <button type="submit" disabled={disabled} className="sikka-login-submit">
        {success ? <><Check size={19} aria-hidden="true"/>Signed in</>
          : busy ? <><LoaderCircle className="sikka-login-spinner" size={19} aria-hidden="true"/>Signing in…</>
            : "Sign In"}
      </button>
    </form>

    <p className="sikka-login-card-footer">© SIKKA Inventory Management System.</p>
  </section>;
}
