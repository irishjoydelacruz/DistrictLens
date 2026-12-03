"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { logActivity } from "@/lib/activity-log";

const inputClass =
  "w-full border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 transition-colors focus:border-[#123D73] focus:outline-none focus:ring-2 focus:ring-[#123D73]/20";
const labelClass = "mb-1.5 block text-sm font-bold text-slate-800";

export default function ChangeEmailModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [newEmail, setNewEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  if (!open) return null;

  function close() {
    if (busy) return;
    setNewEmail("");
    setPassword("");
    setError("");
    setSent(false);
    onClose();
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    const email = newEmail.trim().toLowerCase();

    if (!email) {
      setError("Please enter your new email address.");
      return;
    }

    if (!password) {
      setError("Please enter your current password.");
      return;
    }

    setBusy(true);

    try {
      const supabase = createClient();

      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user?.email) {
        throw new Error("Session expired. Please log in again.");
      }

      // Google accounts have no DistrictLens password and use their Google email.
      if (user.app_metadata?.provider === "google") {
        throw new Error(
          "Your account uses Google sign-in. Change your email in your Google account instead."
        );
      }

      if (email === user.email.toLowerCase()) {
        throw new Error("That is already your current email.");
      }

      // Verify the current password first.
      const { error: passwordError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password,
      });

      if (passwordError) {
        throw new Error("Incorrect password.");
      }

      // Supabase sends the confirmation link. Nothing changes until it is clicked.
      const { error: updateError } = await supabase.auth.updateUser(
        { email },
        {
          emailRedirectTo: `${window.location.origin}/login?notice=emailchanged`,
        }
      );

      if (updateError) {
        throw new Error(updateError.message);
      }

      await logActivity({
        action: "auth.email_change_requested",
        entityType: "user",
        entityId: user.id,
        details: `requested to change their email to ${email}.`,
      });

      setNewEmail(email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-1100 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-email-title"
        className="w-full max-w-md border border-[#DCD6FF] bg-white p-6 shadow-2xl sm:p-8"
      >
        <h2
          id="change-email-title"
          className="text-center text-xl font-bold text-[#27205C]"
        >
          Change Email
        </h2>

        {sent ? (
          <>
            <p className="mt-3 text-center text-sm leading-6 text-slate-600">
              We sent a confirmation link to{" "}
              <span className="font-semibold text-slate-900">{newEmail}</span>.
              Your email will change only after you confirm it. Until then,
              keep using your current email to log in.
            </p>

            <button
              type="button"
              onClick={close}
              className="mt-6 w-full bg-linear-to-r from-[#342992] to-[#5366C8] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
            >
              Done
            </button>
          </>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="new-email" className={labelClass}>
                New email address
              </label>

              <input
                id="new-email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Enter your new email"
                autoComplete="off"
                required
                autoFocus
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="current-password" className={labelClass}>
                Current password
              </label>

              <input
                id="current-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your current password"
                autoComplete="current-password"
                required
                className={inputClass}
              />
            </div>

            {error && (
              <p
                role="alert"
                className="border border-red-200 bg-red-50 p-3 text-sm text-red-700"
              >
                {error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={close}
                disabled={busy}
                className="border border-[#D9D4EE] px-4 py-3 text-sm font-semibold text-[#5145B5] transition hover:bg-indigo-50 disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={busy}
                className="bg-linear-to-r from-[#342992] to-[#5366C8] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 disabled:opacity-50"
              >
                {busy ? "Sending..." : "Send confirmation"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}