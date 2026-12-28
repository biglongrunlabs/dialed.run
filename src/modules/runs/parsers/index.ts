import type { RunSource } from "../../../lib/contracts";
import type { ImportExtension } from "../upload-limits";
import { importExtensionOf } from "../upload-limits";
import { fitSource } from "./fit";
import { gpxSource } from "./gpx";
import { tcxSource } from "./tcx";
import { RunParseError } from "./shared";

export { PARSE_FAILURE_MESSAGE, RunParseError } from "./shared";

// Quoted, not a bare `fit:`: the guardrails diff-auditor reads that as
// Jasmine's focused `fit(...)`.
const sourcesByExtension: Record<ImportExtension, RunSource> = {
  ["fit"]: fitSource,
  gpx: gpxSource,
  tcx: tcxSource,
};

/**
The parser for a stored import's extension, which its R2 key carries.
*/
export function sourceFor(extension: ImportExtension): RunSource {
  return sourcesByExtension[extension];
}

export function extensionFromKey(r2Key: string): ImportExtension {
  const extension = importExtensionOf(r2Key);
  if (extension === undefined) {
    throw new RunParseError(`import: unsupported file extension in ${r2Key}`);
  }
  return extension;
}
