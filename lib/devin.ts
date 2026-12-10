// Devin API client for M6. The key in DEVIN_API_KEY is a v1 service key (apk_…), so this uses
// the v1 endpoints: POST /v1/sessions and GET /v1/sessions/{id}.

const BASE = "https://api.devin.ai/v1";

export interface DevinSession {
  id: string;
  url: string;
}

export interface DevinStatus {
  status: string;
  // working, blocked, expired, finished, suspend_requested, … (null while Devin starts up)
  statusEnum: string | null;
  pullRequestUrl: string | null;
}

const key = () => {
  const value = process.env.DEVIN_API_KEY;
  if (!value) throw new Error("DEVIN_API_KEY is not set. See .env.example.");
  return value;
};

const call = async (path: string, init: RequestInit = {}) => {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key()}`, "Content-Type": "application/json", ...init.headers },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Devin ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as Record<string, unknown>;
};

export const sessionUrl = (id: string) => `https://app.devin.ai/sessions/${id.replace(/^devin-/, "")}`;

// The session ID is the last part of the session link.
export const sessionIdFromUrl = (url: string) => {
  const id = /\/sessions\/([A-Za-z0-9-]+)\/?$/.exec(url)?.[1];
  return id ? (id.startsWith("devin-") ? id : `devin-${id}`) : null;
};

// idempotent: the same prompt returns the session already running instead of starting a second one.
export const startSession = async ({
  prompt,
  title,
  tags = [],
}: {
  prompt: string;
  title: string;
  tags?: string[];
}): Promise<DevinSession> => {
  const body = await call("/sessions", {
    method: "POST",
    body: JSON.stringify({ prompt, title, tags, idempotent: true }),
  });
  const id = String(body.session_id ?? "");
  if (!id) throw new Error("Devin did not return a session ID.");
  return { id, url: typeof body.url === "string" ? body.url : sessionUrl(id) };
};

export const getSession = async (id: string): Promise<DevinStatus> => {
  const body = await call(`/sessions/${encodeURIComponent(id)}`);
  const pr = body.pull_request as { url?: unknown } | null | undefined;
  return {
    status: String(body.status ?? ""),
    statusEnum: typeof body.status_enum === "string" ? body.status_enum : null,
    pullRequestUrl: typeof pr?.url === "string" ? pr.url : null,
  };
};
