"use client";

import dynamic from "next/dynamic";

// The flow needs the camera, GPS and the saved group code, so it renders in the browser only.
const SubmitFlow = dynamic(() => import("./submit-flow"), {
  ssr: false,
  loading: () => <p className="p-6 text-center text-lg text-zinc-600">Loading…</p>,
});

export default function SubmitClient({ venueToken }: { venueToken: string | null }) {
  return <SubmitFlow venueToken={venueToken} />;
}
