export type TelegramFileClient = {
  download(filePath: string): Promise<Blob>;
};

// Downloads into memory only: audio is never written to disk (NFR-4).
export function createTelegramFileClient(token: string, fetchFn: typeof fetch = fetch): TelegramFileClient {
  return {
    async download(filePath) {
      const response = await fetchFn(`https://api.telegram.org/file/bot${token}/${filePath}`, {
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      });
      // The URL holds the bot token, so it is left out of the error.
      if (!response.ok) throw new TelegramFileError(`Telegram file download failed with ${response.status}`);
      return response.blob();
    },
  };
}

export class TelegramFileError extends Error {
  override name = "TelegramFileError";
}

const DOWNLOAD_TIMEOUT_MS = 30_000;
