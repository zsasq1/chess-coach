/** Ошибка с понятным текстом и HTTP-кодом: одинаковая на сервере и в сборке без сервера. */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
