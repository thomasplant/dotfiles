// Load the real installed workflow runtime without modifying either package tree.
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { registerHooks } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const PI_PACKAGE = "@earendil-works/pi-coding-agent";
const WORKFLOW_ROOT = join(homedir(), ".pi", "agent", "npm", "node_modules", "@quintinshaw", "pi-dynamic-workflows");

function commandOutput(command, args, options = {}) {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
  } catch {
    return "";
  }
}

function findPiManifest() {
  const miseBin = commandOutput("mise", ["which", "pi"]);
  // On Windows npm may be a .cmd shim; pass a fixed shell command, not interpolated arguments.
  const findGlobalRoot = () => process.platform === "win32"
    ? commandOutput("npm root -g", [], { shell: true })
    : commandOutput("npm", ["root", "-g"]);
  for (const findRoot of [() => miseBin && dirname(dirname(miseBin)), findGlobalRoot]) {
    const root = findRoot();
    if (!root) continue;
    const manifest = join(root, PI_PACKAGE, "package.json");
    // Resolve symlinks so mise's dependencies are found beside the real package.
    if (existsSync(manifest)) return realpathSync(manifest);
  }
  throw new Error(`Cannot find ${PI_PACKAGE} via 'mise which pi' or 'npm root -g'. Install Pi before running the tests.`);
}

export async function importRealWorkflowRuntime() {
  const entry = join(WORKFLOW_ROOT, "dist", "workflow.js");
  if (!existsSync(entry)) {
    throw new Error("Cannot find the installed workflow runtime. Run 'pi install npm:@quintinshaw/pi-dynamic-workflows' first.");
  }
  const workflowUrl = pathToFileURL(realpathSync(WORKFLOW_ROOT)).href + "/";
  const piParentUrl = pathToFileURL(findPiManifest()).href;

  // Resolve missing workflow peer dependencies from the installed Pi package.
  // Limit the fallback to imports from the workflow package in this test process.
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        const isPeer = specifier === PI_PACKAGE || specifier === "typebox" || specifier.startsWith("typebox/");
        if (error.code !== "ERR_MODULE_NOT_FOUND" || !isPeer || !context.parentURL?.startsWith(workflowUrl)) {
          throw error;
        }
        return nextResolve(specifier, { ...context, parentURL: piParentUrl });
      }
    },
  });
  return import(pathToFileURL(entry).href);
}
