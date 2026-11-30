import { NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import crypto from "crypto"

const MAX_PER_WINDOW = 5
const WINDOW_MS = 10 * 60 * 1000
const COOLDOWN_MS = 3 * 60 * 1000
const DUPLICATE_DAYS = 7

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!, // palitan kung iba ang pangalan sa inyo
  { auth: { persistSession: false } },
)

async function verifyTurnstile(token: string, ip: string) {
  const res = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        secret: process.env.TURNSTILE_SECRET_KEY!,
        response: token,
        remoteip: ip,
      }),
    },
  )
  const data = await res.json()
  return data.success === true
}

// "45 seconds" / "1 minute" / "4 minutes"
function formatWait(seconds: number) {
  if (seconds < 60) {
    const s = Math.max(1, seconds)
    return `${s} second${s === 1 ? "" : "s"}`
  }
  const m = Math.ceil(seconds / 60)
  return `${m} minute${m === 1 ? "" : "s"}`
}

function tooManyRequests(waitSeconds: number, message: string) {
  return NextResponse.json(
    { error: message },
    { status: 429, headers: { "Retry-After": String(waitSeconds) } },
  )
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null)
  if (!body) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 })
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"

  // Per-tao ang limit: base sa contact number (naka-hash), hindi sa IP.
  // Ina-normalize para pareho ang bilang ng 0912..., +63912... at 63912...
  const contact = typeof body.contact === "string" ? body.contact : ""
  const digits = contact.replace(/\D/g, "")
  if (digits.length < 7) {
    return NextResponse.json(
      { error: "Please enter a valid contact number." },
      { status: 400 },
    )
  }
  const normalizedContact = digits.startsWith("63")
    ? "0" + digits.slice(2)
    : digits

  const sourceHash = crypto
    .createHash("sha256")
    .update(normalizedContact + process.env.RATE_LIMIT_SALT)
    .digest("hex")

  const now = Date.now()

  // 1. Cooldown: isang successful report lang kada COOLDOWN_MS
  const { data: lastSuccess, error: cooldownError } = await admin
    .from("submission_attempts")
    .select("created_at")
    .eq("source_hash", sourceHash)
    .eq("succeeded", true)
    .gte("created_at", new Date(now - COOLDOWN_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)

  if (cooldownError) {
    console.error("Rate limit: cooldown query failed:", cooldownError)
  }

  if (lastSuccess?.[0]) {
    const waitSec = Math.ceil(
      (new Date(lastSuccess[0].created_at).getTime() + COOLDOWN_MS - now) /
        1000,
    )
    return tooManyRequests(
      waitSec,
      `Your report was just sent. Please wait ${formatWait(waitSec)} before sending another one.`,
    )
  }

  // 2. Rate limit: MAX_PER_WINDOW attempts kada WINDOW_MS.
  // Kinukuha ang pinakabagong MAX na attempts; kapag puno, ang pinakamatanda
  // sa kanila ang magpapalaya ng slot kapag lumampas na sa window.
  const { data: recent, error: recentError } = await admin
    .from("submission_attempts")
    .select("created_at")
    .eq("source_hash", sourceHash)
    .gte("created_at", new Date(now - WINDOW_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(MAX_PER_WINDOW)

  if (recentError) {
    console.error("Rate limit: window query failed:", recentError)
  }

  if ((recent?.length ?? 0) >= MAX_PER_WINDOW) {
    const oldest = recent![MAX_PER_WINDOW - 1].created_at
    const waitSec = Math.ceil(
      (new Date(oldest).getTime() + WINDOW_MS - now) / 1000,
    )
    return tooManyRequests(
      waitSec,
      `You have sent several reports in a short time. Please try again in ${formatWait(waitSec)}.`,
    )
  }

  // 3. Turnstile (hindi nabibilang sa limit kapag pumalya)
  if (!body.turnstileToken || !(await verifyTurnstile(body.turnstileToken, ip))) {
    return NextResponse.json(
      { error: "Verification failed. Please try again." },
      { status: 400 },
    )
  }

  // Bilangin ang attempt na ito (pumasa na sa Turnstile)
  const { data: attempt, error: attemptError } = await admin
    .from("submission_attempts")
    .insert({ source_hash: sourceHash })
    .select("id")
    .single()

  if (attemptError) {
    console.error("Rate limit: cannot save attempt:", attemptError)
  }

  // 4. Save gamit ang existing RPC
  const address = body.address?.trim() || null

  const { data: tracking, error } = await admin.rpc("submit_customer_report", {
    p_name: body.name,
    p_contact: body.contact,
    p_barangay: body.barangay,
    p_address: address,
    p_type: body.incidentType,
    p_description: body.description,
  })

  if (error || typeof tracking !== "string") {
    const message = error?.message ?? ""
    const friendly = /^(Please|The address)/.test(message)
    return NextResponse.json(
      {
        error: friendly
          ? message
          : "We could not send your report. Please try again.",
      },
      { status: friendly ? 400 : 500 },
    )
  }

  // Successful na ang report, kaya ito lang ang magti-trigger ng cooldown
  if (attempt) {
    const { error: successError } = await admin
      .from("submission_attempts")
      .update({ succeeded: true })
      .eq("id", attempt.id)

    if (successError) {
      console.error("Rate limit: cannot mark attempt as succeeded:", successError)
    }
  }

  // 5. Duplicate check (hindi nito hinaharang ang report kapag pumalya)
  try {
    if (address && body.incidentType !== "Not sure") {
      const cutoff = new Date(
        Date.now() - DUPLICATE_DAYS * 24 * 60 * 60 * 1000,
      ).toISOString()
      const pattern = address
        .toLowerCase()
        .replace(/\s+/g, " ")
        .replace(/[%_]/g, "\\$&")

      const { data: current, error: currentError } = await admin
        .from("customer_reports")
        .select("id")
        .eq("tracking_number", tracking)
        .single()

      if (currentError) {
        console.error("Duplicate check: cannot find new report:", currentError)
      }

      if (current) {
        const { data: matches, error: matchError } = await admin
          .from("customer_reports")
          .select("id")
          .neq("id", current.id)
          .eq("incident_type", body.incidentType)
          .eq("barangay", body.barangay)
          .in("status", ["pending", "verified"])
          .gte("created_at", cutoff)
          .ilike("address", `%${pattern}%`)
          .order("created_at", { ascending: true })
          .limit(1)

        if (matchError) {
          console.error("Duplicate check: search failed:", matchError)
        }

        console.log("Duplicate check matches:", matches)

        if (matches?.[0]) {
          const { error: updateError } = await admin
            .from("customer_reports")
            .update({ possible_duplicate_of: matches[0].id })
            .eq("id", current.id)

          if (updateError) {
            console.error("Duplicate check: update failed:", updateError)
          }
        }
      }
    }
  } catch (e) {
    console.error("Duplicate check failed:", e)
  }

  return NextResponse.json({ trackingNumber: tracking })
}