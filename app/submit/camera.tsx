"use client";

import { useEffect, useRef, useState } from "react";

export interface Captured {
  blob: Blob;
  url: string; // object URL for the preview
  capturedAt: string;
  latitude: number | null;
  longitude: number | null;
  locationProblem: string | null;
}

const MAX_SIDE = 1280; // long side of the uploaded photo
const FIX_MAX_AGE_MS = 60_000; // a GPS fix older than this is read again at the shutter
const FIX_WAIT_MS = 5_000; // how long the shutter waits for a fix

interface Fix {
  latitude: number;
  longitude: number;
  at: number;
}

type CameraState = { kind: "starting" } | { kind: "live" } | { kind: "error"; message: string };
type LocationState = { kind: "waiting" } | { kind: "found"; accuracy: number } | { kind: "problem"; message: string };

const NO_LOCATION_NOTE = "The action will still be sent, and a reviewer will check it.";

const locationMessage = (error: GeolocationPositionError) =>
  error.code === error.PERMISSION_DENIED
    ? `Location permission was refused. ${NO_LOCATION_NOTE} To fix it, allow location for this site in your browser settings.`
    : `Your location could not be found yet. ${NO_LOCATION_NOTE}`;

const cameraMessage = (error: unknown) => {
  const name = error instanceof Error ? error.name : "";
  if (name === "InsecureContext") {
    return "The camera only works on a secure https:// address. Open GreenProof from its QR code or https link.";
  }
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera permission was refused. Allow camera access for this site in your browser settings, then tap Try again.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No camera was found on this device.";
  if (name === "NotReadableError" || name === "AbortError") {
    return "The camera is busy in another app. Close that app, then tap Try again.";
  }
  return "The camera could not start. Tap Try again.";
};

// One fresh reading, or null if there is none within the wait.
const readFix = () =>
  new Promise<Fix | null>((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ latitude: p.coords.latitude, longitude: p.coords.longitude, at: Date.now() }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: FIX_WAIT_MS, maximumAge: 10_000 },
    );
  });

export default function Camera({ onCapture }: { onCapture: (photo: Captured) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fixRef = useRef<Fix | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [camera, setCamera] = useState<CameraState>({ kind: "starting" });
  const [location, setLocation] = useState<LocationState>(() =>
    "geolocation" in navigator
      ? { kind: "waiting" }
      : { kind: "problem", message: `This browser cannot share its location. ${NO_LOCATION_NOTE}` },
  );
  const [busy, setBusy] = useState(false);

  // Camera: rear camera, inside the page. Stopped when this component unmounts.
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    const start = async () => {
      try {
        if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
          throw Object.assign(new Error("insecure"), { name: "InsecureContext" });
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } },
        });
        if (cancelled) return;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        if (!cancelled) setCamera({ kind: "live" });
      } catch (error) {
        if (!cancelled) setCamera({ kind: "error", message: cameraMessage(error) });
      }
    };
    void start();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [attempt]);

  // Location: watched while the camera is open, so a fix is ready when the photo is taken.
  useEffect(() => {
    if (!("geolocation" in navigator)) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        fixRef.current = { latitude: p.coords.latitude, longitude: p.coords.longitude, at: Date.now() };
        setLocation({ kind: "found", accuracy: Math.round(p.coords.accuracy) });
      },
      (error) => {
        if (!fixRef.current) setLocation({ kind: "problem", message: locationMessage(error) });
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  const takePhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || busy) return;
    setBusy(true);
    const capturedAt = new Date().toISOString();

    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) {
      setBusy(false);
      setCamera({ kind: "error", message: "The photo could not be taken. Tap Try again." });
      return;
    }

    // GPS at the moment of the photo: the latest watched fix, or one fresh reading.
    let fix = fixRef.current;
    if (!fix || Date.now() - fix.at > FIX_MAX_AGE_MS) fix = (await readFix()) ?? fix;
    const fresh = fix && Date.now() - fix.at <= FIX_MAX_AGE_MS ? fix : null;

    onCapture({
      blob,
      url: URL.createObjectURL(blob),
      capturedAt,
      latitude: fresh?.latitude ?? null,
      longitude: fresh?.longitude ?? null,
      locationProblem: fresh
        ? null
        : location.kind === "problem"
          ? location.message
          : `No location was found. ${NO_LOCATION_NOTE}`,
    });
  };

  const retry = () => {
    setCamera({ kind: "starting" });
    setAttempt((n) => n + 1);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Capped at half the screen so the shutter stays visible on short phones. */}
      <div className="relative aspect-[3/4] max-h-[50dvh] w-full overflow-hidden rounded-2xl bg-zinc-900">
        <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
        {camera.kind === "starting" && (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-lg text-white">
            Starting the camera…
          </p>
        )}
        {camera.kind === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-zinc-900 p-6 text-center">
            <p role="alert" className="text-lg text-white">
              {camera.message}
            </p>
            <button
              type="button"
              onClick={retry}
              className="min-h-14 rounded-2xl bg-white px-6 text-lg font-semibold text-zinc-900"
            >
              Try again
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={takePhoto}
        disabled={camera.kind !== "live" || busy}
        className="min-h-16 rounded-2xl bg-emerald-700 text-xl font-semibold text-white disabled:bg-zinc-300 disabled:text-zinc-600"
      >
        {busy ? "Getting your location…" : "Take photo"}
      </button>

      <LocationLine location={location} />
    </div>
  );
}

function LocationLine({ location }: { location: LocationState }) {
  if (location.kind === "found") {
    return <p className="text-base text-emerald-800">📍 Location found (within about {location.accuracy} m)</p>;
  }
  if (location.kind === "problem") {
    return (
      <p role="status" className="rounded-xl bg-amber-50 p-3 text-base text-amber-900">
        {location.message}
      </p>
    );
  }
  return <p className="text-base text-zinc-600">📍 Finding your location… Allow location when your phone asks.</p>;
}
