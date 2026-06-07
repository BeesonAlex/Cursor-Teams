import {
  DEFAULT_API_KEY_PATH,
  ensureApiKeyFile,
  type EnsureApiKeyResult,
} from "../auth/key-file.js";

function describeResult(result: EnsureApiKeyResult): string {
  switch (result.source) {
    case "existing-file":
      return "using existing key file";
    case "captured-from-env":
      return "saved key from CURSOR_API_KEY";
    case "env-file-path":
      return "using key file from CURSOR_API_KEY_FILE";
  }
}

export async function runSetup(): Promise<void> {
  const result = ensureApiKeyFile();
  console.log(`Teammate API key ready at ${result.path} (${describeResult(result)})`);
  console.log(
    "\nRun `cursor-teams init` in a project to wire .cursor/mcp.json.",
  );
  console.log("Restart cursor-agent after init.");
}

export { DEFAULT_API_KEY_PATH };
