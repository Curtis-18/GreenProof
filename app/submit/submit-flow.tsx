"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { MAX_QUANTITY } from "@/lib/scoring/config";
import { ACTION_TYPES, WHOLE_NUMBER_TYPES } from "@/lib/types";
import type { ActionType, Status } from "@/lib/types";
import Camera from "./camera";
import type { Captured } from "./camera";

const CODE_KEY = "greenproof.groupCode";
// Visitors who scan the venue QR code ride as the TechX Riders group unless they change it.
const VENUE_GROUP_CODE = "TECHX";
const UPLOAD_TIMEOUT_MS = 45_000;

type Step = "group" | "action" | "photo" | "result";
const STEPS: Step[] = ["group", "action", "photo", "result"];

interface Group {
  code: string;
  name: string;
}

interface Result {
  actionId: string;
  confidence: number;
  status: Status;
  reason: string;
  locationScore: number;
  duplicate: boolean;
  duplicateOf: string | null;
  venueCheckIn: boolean;
}

const ACTION_LABELS: Record<ActionType, { icon: string; quantity: string; one: string; unit: string; photo: string }> = {
  "Tree planted": {
    icon: "🌱",
    quantity: "How many trees did you plant?",
    one: "tree",
    unit: "trees",
    photo: "Photograph the tree",
  },
  "Cycled to TechX": {
    icon: "🚲",
    quantity: "How many kilometres did you cycle?",
    one: "km",
    unit: "km",
    photo: "Photograph your bicycle",
  },
  "Plastic collected": {
    icon: "♻️",
    quantity: "How many plastic bottles or bags did you collect?",
    one: "item",
    unit: "items",
    photo: "Photograph the plastic you collected",
  },
};

const button =
  "min-h-14 w-full rounded-2xl px-5 text-lg font-semibold disabled:bg-zinc-300 disabled:text-zinc-600";
const primary = `${button} bg-emerald-700 text-white active:bg-emerald-800`;
const secondary = `${button} border-2 border-emerald-700 bg-white text-emerald-800`;

const savedCode = () => {
  try {
    return localStorage.getItem(CODE_KEY);
  } catch {
    return null;
  }
};

const remember = (code: string | null) => {
  try {
    if (code) localStorage.setItem(CODE_KEY, code);
    else localStorage.removeItem(CODE_KEY);
  } catch {}
};

// Checks a group code with the server and remembers it on this phone when it is valid.
const lookUpGroup = async (raw: string): Promise<{ group: Group } | { error: string }> => {
  try {
    const res = await fetch(`/api/actions/group?code=${encodeURIComponent(raw.trim().toUpperCase())}`, {
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      remember(null);
      return { error: data.error ?? "That code could not be checked. Try again." };
    }
    remember(data.code);
    return { group: data };
  } catch {
    return { error: "GreenProof could not be reached. Check your connection and try again." };
  }
};

const quantityError = (raw: string, actionType: ActionType) => {
  const n = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(n) || n <= 0) return "Enter a number above 0.";
  if (n > MAX_QUANTITY) return `Enter ${MAX_QUANTITY} or less.`;
  if (WHOLE_NUMBER_TYPES.includes(actionType) && !Number.isInteger(n)) {
    return `Enter a whole number of ${ACTION_LABELS[actionType].unit}.`;
  }
  return null;
};

export default function SubmitFlow({ venueToken }: { venueToken: string | null }) {
  const [initialCode] = useState(() => savedCode() ?? (venueToken ? VENUE_GROUP_CODE : ""));
  const [step, setStep] = useState<Step>("group");
  const [code, setCode] = useState(initialCode);
  const [group, setGroup] = useState<Group | null>(null);
  const [checking, setChecking] = useState(initialCode !== "");
  const [groupError, setGroupError] = useState<string | null>(null);

  const [actionType, setActionType] = useState<ActionType>(venueToken ? "Cycled to TechX" : "Tree planted");
  const [quantity, setQuantity] = useState("1");
  const [photo, setPhoto] = useState<Captured | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const applyLookUp = (outcome: Awaited<ReturnType<typeof lookUpGroup>>) => {
    setChecking(false);
    if ("error" in outcome) {
      setGroupError(outcome.error);
      return;
    }
    setGroup(outcome.group);
    setCode(outcome.group.code);
    setGroupError(null);
    setStep("action");
  };

  // A returning member, or a visitor from the venue QR code, skips straight to the action.
  useEffect(() => {
    if (!initialCode) return;
    let active = true;
    lookUpGroup(initialCode).then((outcome) => {
      if (active) applyLookUp(outcome);
    });
    return () => {
      active = false;
    };
  }, [initialCode]);

  // Free the preview's object URL when the photo changes.
  useEffect(() => () => (photo ? URL.revokeObjectURL(photo.url) : undefined), [photo]);

  const submitCode = (event: React.FormEvent) => {
    event.preventDefault();
    if (!code.trim()) {
      setGroupError("Enter your group code.");
      return;
    }
    setChecking(true);
    setGroupError(null);
    void lookUpGroup(code).then(applyLookUp);
  };

  const changeGroup = () => {
    remember(null);
    setGroup(null);
    setStep("group");
  };

  const send = async () => {
    if (!photo || !group || sending) return;
    setSending(true);
    setSendError(null);
    const form = new FormData();
    form.set("photo", photo.blob, "photo.jpg");
    form.set("groupCode", group.code);
    form.set("actionType", actionType);
    form.set("quantity", quantity.trim());
    form.set("capturedAt", photo.capturedAt);
    if (photo.latitude !== null && photo.longitude !== null) {
      form.set("latitude", String(photo.latitude));
      form.set("longitude", String(photo.longitude));
    }
    if (venueToken) form.set("venueToken", venueToken);
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        body: form,
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSendError(data.error ?? `Something went wrong (error ${res.status}). Tap Send again.`);
        return;
      }
      setResult(data);
      setStep("result");
    } catch (error) {
      setSendError(
        error instanceof Error && error.name === "TimeoutError"
          ? "No answer from GreenProof after 45 seconds. Check your connection, then tap Send again."
          : "The photo could not be sent. Check your connection, then tap Send again.",
      );
    } finally {
      setSending(false);
    }
  };

  const startAgain = () => {
    setPhoto(null);
    setResult(null);
    setSendError(null);
    setQuantity("1");
    setStep("action");
  };

  const qtyError = quantityError(quantity, actionType);
  const labels = ACTION_LABELS[actionType];
  const unit = Number(quantity) === 1 ? labels.one : labels.unit;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-5 p-4 pb-10">
      <header className="flex items-center justify-between">
        <Link href="/" className="text-xl font-semibold tracking-tight text-emerald-900">
          GreenProof
        </Link>
        <StepDots step={step} />
      </header>

      {venueToken && step !== "result" && (
        <p className="rounded-xl bg-sky-50 p-3 text-base text-sky-900">🚲 Venue check-in: TechX. Your ride counts here.</p>
      )}

      {step === "group" && (
        <form onSubmit={submitCode} className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold text-zinc-900">Enter your group code</h1>
          <p className="text-base text-zinc-600">Your group leader has a short code, such as KYG.</p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-label="Group code"
            placeholder="Group code"
            className="min-h-16 rounded-2xl border-2 border-zinc-300 bg-white px-4 text-center text-2xl font-semibold uppercase tracking-widest text-zinc-900 focus:border-emerald-700 focus:outline-none"
          />
          {groupError && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-800">
              {groupError}
            </p>
          )}
          <button type="submit" disabled={checking} className={primary}>
            {checking ? "Checking…" : "Continue"}
          </button>
        </form>
      )}

      {step === "action" && group && (
        <section className="flex flex-col gap-4">
          <GroupLine group={group} onChange={changeGroup} />
          <h1 className="text-2xl font-semibold text-zinc-900">What did you do?</h1>
          <div className="grid grid-cols-1 gap-3" role="radiogroup" aria-label="Action type">
            {ACTION_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={actionType === type}
                onClick={() => setActionType(type)}
                className={`flex min-h-20 items-center gap-4 rounded-2xl border-2 px-5 text-left text-xl font-semibold ${
                  actionType === type
                    ? "border-emerald-700 bg-emerald-50 text-emerald-900"
                    : "border-zinc-300 bg-white text-zinc-900"
                }`}
              >
                <span className="text-3xl" aria-hidden>
                  {ACTION_LABELS[type].icon}
                </span>
                {type}
              </button>
            ))}
          </div>

          <label htmlFor="quantity" className="text-lg font-medium text-zinc-900">
            {labels.quantity}
          </label>
          <div className="flex items-stretch gap-3">
            <Stepper label="Less" onClick={() => setQuantity(String(Math.max(1, Math.floor(Number(quantity) || 1) - 1)))}>
              −
            </Stepper>
            <div className="relative flex-1">
              <input
                id="quantity"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value.replace(",", "."))}
                inputMode={WHOLE_NUMBER_TYPES.includes(actionType) ? "numeric" : "decimal"}
                className="min-h-16 w-full rounded-2xl border-2 border-zinc-300 bg-white px-4 pr-16 text-center text-2xl font-semibold tabular-nums text-zinc-900 focus:border-emerald-700 focus:outline-none"
              />
              <span className="pointer-events-none absolute inset-y-0 right-4 flex items-center text-lg text-zinc-500">
                {unit}
              </span>
            </div>
            <Stepper label="More" onClick={() => setQuantity(String(Math.floor(Number(quantity) || 0) + 1))}>
              +
            </Stepper>
          </div>
          {qtyError && <p className="text-base text-red-800">{qtyError}</p>}

          <button type="button" disabled={qtyError !== null} onClick={() => setStep("photo")} className={primary}>
            Continue to photo
          </button>
        </section>
      )}

      {step === "photo" && group && (
        <section className="flex flex-col gap-4">
          <p className="text-base text-zinc-700">
            {ACTION_LABELS[actionType].icon} {actionType} · {quantity} {unit} ·{" "}
            <button type="button" onClick={() => setStep("action")} className="font-medium text-emerald-800 underline">
              Change
            </button>
          </p>
          <h1 className="text-2xl font-semibold text-zinc-900">
            {photo ? "Send this photo?" : labels.photo}
          </h1>

          {!photo && <Camera onCapture={setPhoto} />}

          {photo && (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local blob preview, not a page image */}
              <img
                src={photo.url}
                alt="The photo you took"
                className="mx-auto max-h-[50dvh] w-auto max-w-full rounded-2xl"
              />
              {photo.locationProblem ? (
                <p className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">{photo.locationProblem}</p>
              ) : (
                <p className="text-base text-emerald-800">📍 Location attached</p>
              )}
              {sendError && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-800">
                  {sendError}
                </p>
              )}
              <button type="button" onClick={send} disabled={sending} className={primary}>
                {sending ? "Checking your photo…" : sendError ? "Send again" : "Send"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhoto(null);
                  setSendError(null);
                }}
                disabled={sending}
                className={secondary}
              >
                Retake
              </button>
              {sending && <p className="text-center text-base text-zinc-600">This usually takes a few seconds.</p>}
            </>
          )}
        </section>
      )}

      {step === "result" && result && (
        <ResultView result={result} actionType={actionType} sentLocation={photo?.latitude != null} sentVenue={venueToken !== null} onAgain={startAgain} />
      )}
    </main>
  );
}

function StepDots({ step }: { step: Step }) {
  const current = STEPS.indexOf(step);
  return (
    <div className="flex items-center gap-2" aria-label={`Step ${current + 1} of ${STEPS.length}`}>
      {STEPS.map((s, i) => (
        <span key={s} className={`h-2.5 w-6 rounded-full ${i <= current ? "bg-emerald-700" : "bg-zinc-300"}`} />
      ))}
    </div>
  );
}

function GroupLine({ group, onChange }: { group: Group; onChange: () => void }) {
  return (
    <p className="text-base text-zinc-700">
      Group: <span className="font-semibold text-zinc-900">{group.name}</span> ({group.code}) ·{" "}
      <button type="button" onClick={onChange} className="font-medium text-emerald-800 underline">
        Change
      </button>
    </p>
  );
}

function Stepper({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="min-h-16 w-16 shrink-0 rounded-2xl border-2 border-zinc-300 bg-white text-3xl font-semibold text-zinc-900 active:bg-zinc-100"
    >
      {children}
    </button>
  );
}

function ResultView({
  result,
  actionType,
  sentLocation,
  sentVenue,
  onAgain,
}: {
  result: Result;
  actionType: ActionType;
  sentLocation: boolean;
  sentVenue: boolean;
  onAgain: () => void;
}) {
  const verified = result.status === "Auto-verified";
  const notes: string[] = [];
  if (result.duplicate) {
    notes.push(`This photo looks like one sent before${result.duplicateOf ? ` (${result.duplicateOf})` : ""}.`);
  }
  if (actionType === "Cycled to TechX" && !result.venueCheckIn) {
    notes.push(sentVenue ? "The venue check-in code was not accepted." : "Rides need the venue check-in: scan the QR code at the venue.");
  }
  if (result.locationScore === 0) {
    notes.push(
      !sentLocation
        ? "No location was attached."
        : actionType === "Cycled to TechX"
          ? "The photo was not taken within 2 km of the venue."
          : "The location is outside Uganda.",
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <div className={`rounded-2xl p-5 ${verified ? "bg-emerald-50" : "bg-amber-50"}`}>
        <div className={`text-3xl font-semibold ${verified ? "text-emerald-800" : "text-amber-900"}`}>
          {verified ? "✓ Verified" : "Sent for review"}
        </div>
        <p className={`mt-2 text-lg ${verified ? "text-emerald-900" : "text-amber-900"}`}>
          {verified
            ? "It already counts on the live counter."
            : "A reviewer will check it. It counts once they approve it."}
        </p>
      </div>

      <div className="rounded-2xl border border-emerald-900/10 bg-white p-5">
        <div className="flex items-baseline justify-between">
          <span className="text-lg font-medium text-zinc-700">Confidence</span>
          <span className="text-4xl font-semibold tabular-nums text-zinc-900">
            {result.confidence}
            <span className="text-xl text-zinc-500"> / 100</span>
          </span>
        </div>
        <div className="mt-3 h-3 overflow-hidden rounded-full bg-zinc-200">
          <div
            className={`h-full rounded-full ${verified ? "bg-emerald-600" : "bg-amber-500"}`}
            style={{ width: `${Math.max(2, result.confidence)}%` }}
          />
        </div>
        <p className="mt-4 text-lg text-zinc-800">“{result.reason}”</p>
        {notes.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-base text-zinc-700">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-sm text-zinc-500">Action {result.actionId}</p>
      </div>

      <button type="button" onClick={onAgain} className={primary}>
        Submit another action
      </button>
      <Link href="/" className={`${secondary} flex items-center justify-center`}>
        See the live counter
      </Link>
    </section>
  );
}
