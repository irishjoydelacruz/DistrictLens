"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { logActivity } from "@/lib/activity-log";

type Step = "loading" | "google" | "form" | "confirm" | "success";

const inputClass =
  "w-full border border-slate-300 bg-white py-2.5 pl-3 pr-11 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#123D73] focus:outline-none focus:ring-1 focus:ring-[#123D73]";
const labelClass = "mb-1.5 block text-sm font-semibold text-slate-700";

// Password input with a show / hide button.
function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>

      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          className={inputClass}
        />

        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500 transition-colors hover:text-[#123D73] focus:outline-none focus-visible:text-[#123D73]"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-5 w-5"
            aria-hidden="true"
          >
            <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
            {visible && <path d="M3 3l18 18" />}
          </svg>
        </button>
      </div>
    </div>
  );
}

export default function ChangePasswordModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>("loading");
  const [email, setEmail] = useState("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // Check how the account signs in each time the popup opens.
  useEffect(() => {
    if (!open) return;

    let isMounted = true;
    setStep("loading");
    setCurrent("");
    setNext("");
    setConfirm("");
    setError("");

    async function checkProvider() {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!isMounted) return;

      if (!user) {
        setError("Unable to load your account. Please log in again.");
        setStep("form");
        return;
      }

      setEmail(user.email ?? "");

      const identities = user.identities ?? [];
      const hasPassword = identities.some(
        (i: { provider: string }) => i.provider === "email",
      );

      // Google-only accounts have no password to change.
      setStep(hasPassword ? "form" : "google");
    }

    void checkProvider();

    return () => {
      isMounted = false;
    };
  }, [open]);

  if (!open) return null;

  function handleReview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (!current) return setError("Enter your current password.");
    if (next.length < 8)
      return setError("New password must be at least 8 characters.");
    if (next === current)
      return setError("New password must be different from the current one.");
    if (next !== confirm) return setError("New passwords do not match.");

    setStep("confirm");
  }

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    setError("");

    try {
      const supabase = createClient();

      // Verify the current password first.
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email,
        password: current,
      });

      if (verifyError) {
        setError("Current password is incorrect.");
        setStep("form");
        return;
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: next,
      });

      if (updateError) {
        setError(updateError.message);
        setStep("form");
        return;
      }

      await logActivity({
        action: "auth.password_change",
        details: "changed their password.",
      });

      setStep("success");
    } catch {
      setError("Something went wrong. Please try again.");
      setStep("form");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-1100 flex items-center justify-center bg-slate-950/55 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-password-title"
        className="w-full max-w-md border border-slate-200 bg-white shadow-xl"
      >
        <div className="border-b border-slate-200 px-6 py-4">
          <h2
            id="change-password-title"
            className="text-lg font-bold text-[#123D73]"
          >
            Change Password
          </h2>
        </div>

        <div className="px-6 py-5">
          {step === "loading" && (
            <p className="text-sm text-slate-500">Checking your account...</p>
          )}

          {step === "google" && (
            <>
              <p className="text-sm leading-6 text-slate-600">
                This account signs in with Google, so there is no password to
                change here. To update your password, manage it through your
                Google account settings.
              </p>

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="border border-[#123D73] bg-[#123D73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D2F59]"
                >
                  Close
                </button>
              </div>
            </>
          )}

          {step === "form" && (
            <form onSubmit={handleReview} className="space-y-4">
              <PasswordField
                id="cp-current"
                label="Current password"
                value={current}
                onChange={setCurrent}
                autoComplete="current-password"
              />

              <PasswordField
                id="cp-new"
                label="New password"
                value={next}
                onChange={setNext}
                autoComplete="new-password"
                placeholder="At least 8 characters"
              />

              <PasswordField
                id="cp-confirm"
                label="Confirm new password"
                value={confirm}
                onChange={setConfirm}
                autoComplete="new-password"
              />

              {error && (
                <p
                  role="alert"
                  className="border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
                >
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="border border-[#123D73] bg-[#123D73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D2F59]"
                >
                  Continue
                </button>
              </div>
            </form>
          )}

          {step === "confirm" && (
            <>
              <p className="text-sm leading-6 text-slate-600">
                Are you sure you want to change your password? A notice will be
                sent to your registered email address.
              </p>

              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setStep("form")}
                  disabled={saving}
                  className="border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="border border-[#123D73] bg-[#123D73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D2F59] disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Yes, change password"}
                </button>
              </div>
            </>
          )}

          {step === "success" && (
            <>
              <p className="text-sm leading-6 text-slate-600">
                Your password has been changed. Use the new password the next
                time you log in.
              </p>

              <div className="mt-6 flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="border border-[#123D73] bg-[#123D73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0D2F59]"
                >
                  Done
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}