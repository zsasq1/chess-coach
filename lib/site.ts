/** Сборка для GitHub Pages: сервера нет, данные и ключ DeepSeek хранятся в браузере. */
export const STATIC = process.env.NEXT_PUBLIC_STATIC === "1";

/** На GitHub сайт лежит не в корне, а в папке с именем репозитория. */
export const asset = (path: string): string => `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${path}`;
