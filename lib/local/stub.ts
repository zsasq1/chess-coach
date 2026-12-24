// В сборке с сервером локальный backend не нужен и не должен попадать в клиентские файлы.
export async function localFetch(): Promise<Response> {
  throw new Error("Локальный API недоступен в сборке с сервером");
}
