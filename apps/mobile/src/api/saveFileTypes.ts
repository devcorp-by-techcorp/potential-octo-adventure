export interface RemoteFile { url: string; headers: Record<string, string>; filename: string; contentType: string }
/** Fetches a private file and hands it to the person. Rejects with a SaveError. */
export type SaveFile = (file: RemoteFile) => Promise<void>;

export class SaveError extends Error {
  /** The server's status, or 0 when it was not reached or the device could not keep the file. */
  status: number;
  constructor(status: number) {
    super("The file could not be saved");
    this.name = "SaveError";
    this.status = status;
  }
}
