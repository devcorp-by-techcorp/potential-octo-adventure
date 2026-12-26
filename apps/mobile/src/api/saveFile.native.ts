import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import { SaveError } from "./saveFileTypes";
import type { SaveFile } from "./saveFileTypes";

export { SaveError };

/** Opens the phone's share sheet, where the file can be viewed, saved or sent on. */
export const saveFile: SaveFile = async ({ url, headers, filename, contentType }) => {
  // The name comes from the studio's upload: keep what is safe in a path on both systems.
  const target = `${FileSystem.cacheDirectory}${filename.replace(/[^\w.\- ]+/g, "_")}`;
  try {
    const { status } = await FileSystem.downloadAsync(url, encodeURI(target), { headers });
    if (status !== 200) throw new SaveError(status);
    await Sharing.shareAsync(encodeURI(target), { mimeType: contentType, dialogTitle: filename });
  } catch (e) {
    throw e instanceof SaveError ? e : new SaveError(0);
  } finally {
    // Private: no copy stays in the app. Android's sheet returns before the other app has read the
    // file, so there it is left for the next download of the same name, or the system, to replace.
    if (process.env.EXPO_OS === "ios") await FileSystem.deleteAsync(encodeURI(target), { idempotent: true }).catch(() => {});
  }
};
