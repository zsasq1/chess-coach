import { STATIC } from "./site";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

export async function apiFetch(path: string, init: RequestInit & { json?: unknown } = {}): Promise<Response> {
  const { json, ...rest } = init;
  let response: Response;
  try {
    if (STATIC) {
      const { localFetch } = await import("./local/backend");
      response = await localFetch(path, rest.method ?? (json === undefined ? "GET" : "POST"), json, rest.signal);
    } else {
      response = await fetch(path, {
        ...rest,
        ...(json === undefined
          ? {}
          : { method: rest.method ?? "POST", body: JSON.stringify(json), headers: { "Content-Type": "application/json" } }),
      });
    }
  } catch (error) {
    if (error instanceof DOMException) throw error;
    throw new ApiError(0, "Нет связи с сервером. Проверь интернет");
  }
  if (response.ok) return response;
  if (response.status === 401 && location.pathname !== "/login") {
    // Полная перезагрузка намеренная: сбрасывает состояние партии при потере входа.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    location.assign(`/login?next=${encodeURIComponent(location.pathname)}`);
  }
  const body = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
  throw new ApiError(response.status, body.error ?? "Ошибка сервера", body.code);
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  return (await apiFetch(path, init)).json() as Promise<T>;
}
