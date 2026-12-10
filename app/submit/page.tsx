import type { Metadata } from "next";
import SubmitClient from "./submit-client";

export const metadata: Metadata = { title: "Submit an action · GreenProof" };

// /submit?venue=TOKEN comes from the venue QR code: it preselects Cycled to TechX and sends the token.
export default async function Submit({ searchParams }: PageProps<"/submit">) {
  const { venue } = await searchParams;
  const venueToken = typeof venue === "string" && venue.trim() !== "" ? venue.trim() : null;
  return <SubmitClient venueToken={venueToken} />;
}
