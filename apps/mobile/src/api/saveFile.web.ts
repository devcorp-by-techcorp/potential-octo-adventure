import { SaveError } from "./saveFileTypes";
import type { SaveFile } from "./saveFileTypes";

export { SaveError };

/** The browser saves it, as with any download. The session cookie signs the request. */
export const saveFile: SaveFile = async ({ url, headers, filename }) => {
  let blob: Blob;
  try {
    const response = await fetch(url, { headers, credentials: "include" });
    if (!response.ok) throw new SaveError(response.status);
    blob = await response.blob();
  } catch (e) {
    throw e instanceof SaveError ? e : new SaveError(0);
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
