"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useResendCooldown } from "@/lib/use-resend-cooldown";

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const { remaining, start, canResend } = useResendCooldown(
    "districtlens:reset-resend",
    60
  );

  // Shared by the first send and by "Resend".
  const sendResetEmail = async () => {
    setLoading(true);
    setMessage("");
    setError("");

    try {
      const supabase = createClient();

      const { error: resetError } = await supabase.auth.resetPasswordForEmail(
        identifier.trim().toLowerCase(),
        {
          redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
        }
      );

      if (resetError) {
        // Supabase returns an error when its email rate limit is hit.
        const limited =
          resetError.status === 429 ||
          /rate limit|seconds/i.test(resetError.message);

        if (limited) {
          start(60);
          setError(
            "Too many requests. Please wait a moment before trying again."
          );
        } else {
          setError("Unable to send the reset email. Please try again.");
        }
        return;
      }

      // Same message whether or not the email exists.
      setSent(true);
      start(60);
      setMessage(
        "If this email is registered, a reset link has been sent. Check your inbox and spam folder."
      );
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (loading || !canResend) return;
    await sendResetEmail();
  };

  const handleResend = async () => {
    if (loading || !canResend) return;
    await sendResetEmail();
  };

  const handleChangeEmail = () => {
    setSent(false);
    setMessage("");
    setError("");
  };

  return (
    <main className="flex min-h-dvh w-full items-stretch justify-center bg-white min-[640px]:items-center min-[640px]:bg-[#F3F6FB] lg:p-6">
      {/* MAIN CARD */}
      <div className="relative flex min-h-dvh w-full max-w-135.5 flex-col justify-center bg-white px-5 py-20 min-[400px]:px-7 sm:px-10 sm:py-16 min-[640px]:min-h-0 min-[640px]:border min-[640px]:border-slate-200 min-[640px]:px-10 min-[640px]:py-12 min-[640px]:shadow-[0_20px_50px_rgba(15,42,92,0.10)]">
        {/* BACK BUTTON */}
        <Link
          href="/login"
          className="absolute left-4 top-4 z-20 flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-[#123D73] transition hover:bg-[#123D73]/10 sm:left-5 sm:top-5"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M15 19l-7-7 7-7"
            />
          </svg>
          Back
        </Link>

        {/* MAIN CONTENT */}
        <div className="my-auto w-full">
          {/* BRANDING */}
          <div className="mb-9 mt-4 flex flex-col items-center">
            {/* LOGO AND TITLE */}
            <div className="flex items-center justify-center gap-4">
              {/* LOGO */}
              <div className="relative h-20 w-20 shrink-0">
                <Image
                  src="/images/districtlenslogo.png"
                  alt="DistrictLens Logo"
                  fill
                  priority
                  sizes="80px"
                  className="object-contain"
                />
              </div>

              {/* DIVIDER */}
              <div className="h-14 w-px bg-slate-200" />

              {/* BRAND NAME */}
              <div className="flex flex-col">
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
                  <span className="text-[#123D73]">District</span>
                  <span className="text-[#00A6D6]">Lens</span>
                </h1>

                <p className="mt-1 text-[10px] font-bold tracking-[0.2em] text-slate-400">
                  AUTHORIZED PERSONNEL
                </p>
              </div>
            </div>

            {/* DESCRIPTION */}
            <p className="mt-5 max-w-sm text-center text-sm leading-6 text-slate-500">
              Operations Dashboard and Incident Monitoring System
            </p>
          </div>

          {/* FORM HEADER */}
          <div className="mb-7">
            <h2 className="text-2xl font-bold tracking-tight text-[#123D73] sm:text-[27px]">
              Reset Your Password
            </h2>

            <p className="mt-3 text-sm leading-7 text-slate-500 sm:text-base">
              Enter your registered email address to receive a password reset
              link.
            </p>
          </div>

          {/* FORGOT PASSWORD FORM */}
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* EMAIL INPUT */}
            <div>
              <label
                htmlFor="identifier"
                className="mb-2 block text-sm font-semibold text-slate-700"
              >
                Registered Email Address
              </label>

              <div className="relative">
                {/* EMAIL ICON */}
                <svg
                  className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" strokeWidth="1.8" />
                  <path
                    d="m3 7 9 6 9-6"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>

                <input
                  id="identifier"
                  type="email"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="Enter your registered email"
                  autoComplete="email"
                  required
                  readOnly={sent}
                  className="w-full rounded-xl border border-slate-300 bg-white py-4 pl-12 pr-4 text-sm text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-[#00A6D6] focus:ring-2 focus:ring-[#00A6D6]/20 read-only:bg-slate-50"
                />
              </div>
            </div>

            {/* ERROR MESSAGE */}
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600"
              >
                {error}
              </div>
            )}

            {/* SUCCESS MESSAGE */}
            {message && (
              <div
                role="status"
                className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700"
              >
                {message}
              </div>
            )}

            {/* SUBMIT / RESEND BUTTON */}
            {!sent ? (
              <button
                type="submit"
                disabled={loading || !canResend}
                className="flex w-full cursor-pointer items-center justify-center rounded-xl bg-[#123D73] px-4 py-4 text-sm font-bold tracking-wide text-white shadow-md transition hover:bg-[#0D2F5A] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <svg
                      className="mr-2 h-5 w-5 animate-spin"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      />
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                      />
                    </svg>
                    SENDING...
                  </>
                ) : !canResend ? (
                  `TRY AGAIN IN ${remaining}s`
                ) : (
                  "SEND RESET LINK"
                )}
              </button>
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={loading || !canResend}
                  className="flex w-full cursor-pointer items-center justify-center rounded-xl border border-[#123D73] bg-white px-4 py-4 text-sm font-bold tracking-wide text-[#123D73] transition hover:bg-[#123D73]/5 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {loading
                    ? "SENDING..."
                    : canResend
                      ? "RESEND EMAIL"
                      : `RESEND AVAILABLE IN ${remaining}s`}
                </button>

                <button
                  type="button"
                  onClick={handleChangeEmail}
                  className="w-full cursor-pointer text-center text-sm font-semibold text-[#123D73] underline-offset-2 hover:underline"
                >
                  Use a different email address
                </button>
              </div>
            )}
          </form>

          {/* INFORMATION */}
          <p className="mt-7 text-center text-sm leading-6 text-slate-400">
            Reset links are time-limited and may only be used once. Requesting
            a new link makes the previous one invalid.
          </p>
        </div>
      </div>
    </main>
  );
}