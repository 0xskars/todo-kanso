/** Escapes text for HTML content and attributes. */
export const esc = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Undoes `esc`. */
export const unesc = (html: string): string => html.replace(/&#(38|60|62|34|39);/g, (_, code: string) => String.fromCharCode(Number(code)))
