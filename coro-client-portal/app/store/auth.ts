"use client";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3002/api";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export interface ClientUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: "CLIENT_MANAGER" | "CLIENT_CORPORATE";
  clientId: string;
  clientName: string;
  organizationId: string;
  populationPermissions: Array<
    "POPULATION_PREPARE" | "POPULATION_APPROVE" | "POPULATION_SEND"
  >;
  operationalReviewPermissions: Array<
    "REX_CREATE" | "REX_EDIT" | "REX_REVIEW" | "REX_FINALIZE"
  >;
  correctiveActionPermissions: Array<
    | "CORRECTIVE_ACTION_CREATE"
    | "CORRECTIVE_ACTION_EDIT"
    | "CORRECTIVE_ACTION_COMPLETE"
    | "CORRECTIVE_ACTION_VERIFY"
    | "CORRECTIVE_ACTION_CLOSE"
    | "CORRECTIVE_ACTION_REPORT_GENERATE"
  >;
  displayPermissions: Array<
    | "DISPLAY_CLIENT_PLAN_READ"
    | "DISPLAY_CLIENT_PREVIEW"
    | "DISPLAY_CLIENT_LOCATION_READ"
    | "DISPLAY_CLIENT_OBSERVATION_SUBMIT"
    | "DISPLAY_CLIENT_OBSERVATION_READ"
    | "DISPLAY_CLIENT_CONTENT_SUBMIT"
  >;
  displayBuildingIds: string[];
  /** Profil sécurité : compte limité aux opérations de ses bâtiments. */
  securityRole?: "SECURITY_AGENT" | "SECURITY_SUPERVISOR" | "SECURITY_MANAGER" | null;
  jobTitle?: string | null;
  buildingIds?: string[];
}

/**
 * Session client (audit M3-05) : le jeton vit dans un cookie httpOnly posé
 * par l'API, illisible ici. getToken() ne renvoie plus qu'un éventuel jeton
 * hérité d'une session ouverte avant le passage au cookie.
 */
export function getToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }

  return localStorage.getItem("coro_client_token");
}

/** En-têtes des appels API : anti-CSRF et, au besoin, jeton hérité. */
export function sessionHeaders(): Record<string, string> {
  const legacy = getToken();
  return {
    "X-Requested-With": "coro-portal",
    ...(legacy ? { Authorization: `Bearer ${legacy}` } : {}),
  };
}

export function getUser(): ClientUser | null {
  if (typeof window === "undefined") {
    return null;
  }

  const storedUser = localStorage.getItem("coro_client_user");

  if (!storedUser) {
    return null;
  }

  try {
    return JSON.parse(storedUser) as ClientUser;
  } catch {
    clearAuth();
    return null;
  }
}

export function setAuth(_token: string | null | undefined, user: ClientUser) {
  if (typeof window === "undefined") {
    return;
  }

  // Le jeton n'est plus stocké dans le navigateur (cookie httpOnly).

  localStorage.setItem("coro_client_user", JSON.stringify(user));
}

export function clearAuth() {
  if (typeof window === "undefined") {
    return;
  }

  localStorage.removeItem("coro_client_token");

  localStorage.removeItem("coro_client_user");

  // Efface le cookie de session côté serveur.
  void fetch(`${API_URL}/client-auth/logout`, {
    method: "POST",
    credentials: "include",
    headers: { "X-Requested-With": "coro-portal" },
  }).catch(() => undefined);

  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith("coro_client_trusted_")) localStorage.removeItem(key);
  }

  void import("../offline-documents/offline-vault")
    .then(({ purgeOfflineData }) => purgeOfflineData())
    .catch(() => undefined);
}

export function isAuthenticated(): boolean {
  return Boolean(getUser() || getToken());
}

function handleUnauthorized() {
  clearAuth();

  if (typeof window !== "undefined") {
    window.location.replace("/login");
  }
}

async function parseResponse(res: Response) {
  const contentType = res.headers.get("content-type");

  if (contentType?.includes("application/json")) {
    return res.json();
  }

  return res.text();
}

export async function apiGet(path: string) {

  const res = await fetch(`${API_URL}${path}`, {
    method: "GET",

    credentials: "include",
    headers: {
      ...sessionHeaders(),
      "Content-Type": "application/json",
    },
  });

  if (res.status === 401) {
    handleUnauthorized();
    throw new ApiError("Non autorisé", 401);
  }

  const data = await parseResponse(res);

  if (!res.ok) {
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
      typeof data === "object" ? data?.errors : undefined,
    );
  }

  return data;
}

export async function apiPost(path: string, body: unknown) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: {
      ...sessionHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error("Non autorisé");
  }
  const data = await parseResponse(res);
  if (!res.ok) {
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
      typeof data === "object" ? data?.errors : undefined,
    );
  }
  return data;
}

export async function apiPatch(path: string, body: unknown) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "PATCH",
    credentials: "include",
    headers: {
      ...sessionHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new ApiError("Non autorisé", 401);
  }
  const data = await parseResponse(res);
  if (!res.ok) {
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
      typeof data === "object" ? data?.errors : undefined,
    );
  }
  return data;
}

export async function apiPut(path: string, body: unknown) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "PUT",
    credentials: "include",
    headers: {
      ...sessionHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error("Non autorisé");
  }
  const data = await parseResponse(res);
  if (!res.ok) {
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
    );
  }
  return data;
}

export async function apiDelete(path: string) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "DELETE",
    credentials: "include",
    headers: sessionHeaders(),
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error("Non autorise");
  }
  const data = await parseResponse(res);
  if (!res.ok)
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
    );
  return data;
}

export async function apiUpload(path: string, body: FormData) {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: sessionHeaders(),
    body,
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error("Non autorise");
  }
  const data = await parseResponse(res);
  if (!res.ok)
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
    );
  return data;
}

export async function apiDownload(path: string) {
  const res = await fetch(`${API_URL}${path}`, {
    credentials: "include",
    headers: sessionHeaders(),
  });
  if (res.status === 401) {
    handleUnauthorized();
    throw new Error("Non autorise");
  }
  if (!res.ok) {
    const data = await parseResponse(res);
    throw new ApiError(
      typeof data === "string" ? data : data?.message || "Erreur API",
      res.status,
    );
  }
  const disposition = res.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/i);
  return {
    blob: await res.blob(),
    filename: match?.[1] ?? "rapport-evidence.pdf",
  };
}
