import { KosArchiveRefusal } from "../dataSource/kosArchive.js";
import { TYPING_NOT_MERGED } from "../dataSource/kosSharedDoc.js";

/** What the editor says of a file it cannot open: the Archive's own refusal of one, and the tip on its row. */
export const NOT_EDITABLE = "Only .ks, .txt and .json files can be edited here.";

/*
 * What the Script Editor tells the operator when the Archive refuses a
 * command, by the refusal's code. The mod's own catalogue sentence names the
 * condition in the terms every client shares; these say it as this editor
 * shows it, with what to do next.
 */
const REFUSALS: Record<string, string> = {
  "kos.fileChanged": "This file changed since it was opened. Open it again to see the newer text.",
  "kos.fileExists": "A file with that name already exists. Choose another name.",
  "kos.fileNotFound": "This file is no longer in the Archive. It may have been renamed or deleted.",
  "kos.badPath":
    "That name is not allowed. Use letters, digits, _, - and ., and end a file name in .ks, .txt or .json.",
  "kos.fileType": NOT_EDITABLE,
  "kos.notText": "This file is not text, so it cannot be edited here.",
  "kos.fileTooLarge": "This file is too large to edit here.",
  "kos.notAFile": "That is a folder, not a file.",
  "kos.revisionNotFound": "That saved version is no longer kept. Only the last 50 versions of a file are.",
  "kos.docNotOpen": "This file was closed. Open it again to keep editing.",
  "kos.badChange": "An edit could not be applied. Open the file again to keep editing.",
  "kos.notInEditor": "Files are chosen for a CPU only while the craft is in the VAB or SPH.",
  "kos.partNotFound": "That CPU is no longer on the craft.",
  [TYPING_NOT_MERGED]: "Your typing from while the link to the game was down could not be merged and is not in the shared text.",
};

/** Every refusal sentence the editor can show, then the one it shows when the Archive does not answer. */
export function refusalMessages(): string[] {
  return [...Object.values(REFUSALS), NO_ANSWER];
}

const NO_ANSWER = "The Archive did not answer. Check the connection to the game and try again.";

/** The sentence the editor shows for a failed Archive or shared-text command. */
export function messageFor(error: unknown): string {
  if (error instanceof KosArchiveRefusal) {
    return REFUSALS[error.reason ?? ""] ?? REFUSALS[error.errorCode] ?? `The Archive refused that (${error.reason ?? error.errorCode}).`;
  }
  if (typeof error === "object" && error !== null) {
    const reason = Reflect.get(error, "reason");
    if (typeof reason === "string" && REFUSALS[reason]) return REFUSALS[reason]!;
  }
  return NO_ANSWER;
}

/** What the editor says of a Run refused because the CPU's copy of the file is not the one last read. A second Run saves over it. */
export function runRefusedMessage(file: string, cpu: string): string {
  return `The copy of ${file} on ${cpu} has changed, so nothing ran. Press Run again to replace it.`;
}

/** "Guidance", "Guidance and Flight Director", "Guidance, Flight Director and Booster". */
export function listOfNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
