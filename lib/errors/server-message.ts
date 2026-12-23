// The app configures this shared instance (lib/i18n/config.ts); no React binding is needed to read it.
import i18n from "i18next";

/** The API answers in Chinese; show English readers the same message in English. */
export async function localizeServerMessage(message: string): Promise<string> {
  if (!i18n.language?.startsWith("en") || !/[\u4e00-\u9fff]/.test(message)) return message;
  try {
    return (await import("./server-messages.en")).translateServerMessage(message);
  } catch {
    return message;
  }
}
