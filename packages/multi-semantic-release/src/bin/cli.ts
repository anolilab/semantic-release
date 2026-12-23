import { exit } from "node:process";

// eslint-disable-next-line e18e/ban-dependencies
import yargs from "yargs";
// eslint-disable-next-line e18e/ban-dependencies
import { hideBin } from "yargs/helpers";

import logger from "../logger";
import multiSemanticRelease from "../multi-semantic-release";

const splitList = (values: string[]): string[] => {
    if (values.length === 1 && values[0]?.trim() === "false") {
        return [];
    }

    const result: string[] = [];

    for (const value of values) {
        result.push(...value.split(",").map((x: string) => x.trim()));
    }

    return result;
};

const stringList = {
    array: true,
    coerce: splitList,
    type: "array" as const,
};

/**
 * Split the comma-separated lists of the rootFiles options; yargs doesn't coerce dotted options.
 * @param rootFiles The parsed rootFiles options.
 * @returns The options with their lists split.
 */
const splitRootFilesLists = (rootFiles: Record<string, unknown>): Record<string, unknown> => {
    const lists = Object.entries(rootFiles)
        .filter(([key, value]) => (key === "files" || key === "packages") && Array.isArray(value))
        .map(([key, value]) => [key, splitList((value as unknown[]).map(String))]);

    return { ...rootFiles, ...Object.fromEntries(lists) };
};

const cli = yargs(hideBin(process.argv))
    .usage("$0 [args]")
    .scriptName("multi-semantic-release")
    .option("d", { alias: "dry-run", default: false, describe: "Skip publishing", group: "Options", type: "boolean" })
    .option("h", { alias: "help", group: "Options" })
    .option("debug", {
        describe: "Output debugging information.",
        type: "boolean",
    })
    .option("silent", {
        describe: "Do not print configuration information.",
        type: "boolean",
    })
    .option("sequential-init", {
        describe: "Avoid hypothetical concurrent initialization collisions.",
        type: "boolean",
    })
    .option("sequential-prepare", {
        describe: "Avoid hypothetical concurrent preparation collisions. Do not use if your project have cyclic dependencies.",
        type: "boolean",
    })
    .option("publish-concurrency", {
        describe: "Number of packages that can publish at the same time. Everything but the publish step still runs one package after the other. Default: 1",
        type: "number",
    })
    .option("first-parent", {
        describe: "Apply commit filtering to current branch only.",
        type: "boolean",
    })
    .option("deps.bump", {
        describe: "Define deps version updating rule. Allowed: override, satisfy, inherit.",
        type: "string",
    })
    .option("deps.release", {
        describe: "Define release type for dependent package if any of its deps changes. Supported values: patch, minor, major, inherit.",
        type: "string",
    })
    .option("deps.prefix", {
        describe:
            "Optional prefix to be attached to the next dep version if '--deps.bump' set to 'override'. Supported values: '^' | '~' | '' (empty string as default).",
        type: "string",
    })
    .option("b", { alias: "branches", describe: "Git branches to release from", ...stringList, group: "Options" })
    .option("ci", { describe: "Toggle CI verifications", group: "Options", type: "boolean" })
    .option("ignore-packages", {
        ...stringList,
        describe: "Packages list to be ignored on bumping process",
    })
    .option("ignore-private", {
        describe: "Exclude private packages. Enabled by default, pass 'no-ignore-private' to disable.",
        type: "boolean",
    })
    .option("root-files.files", {
        ...stringList,
        describe: "Root files (relative to the workspace root) whose changes trigger releases, e.g. pnpm-lock.yaml",
    })
    .option("root-files.release", {
        choices: ["patch", "minor", "major", "inherit"],
        describe: "Release type when a root file triggers a release. Supported values: patch, minor, major, inherit.",
        type: "string",
    })
    .option("root-files.scope", {
        choices: ["all", "affected"],
        describe: "Release all packages on a root file change, or only those whose production dependencies changed in pnpm-lock.yaml.",
        type: "string",
    })
    .option("root-files.packages", {
        ...stringList,
        describe: "Names of the packages root file changes apply to. Default: all packages",
    })
    .option("trigger-root-files", { ...stringList, deprecated: "use --root-files.files", hidden: true })
    .option("root-files-scope", { deprecated: "use --root-files.scope", hidden: true, type: "string" })
    .option("root-files-packages", { ...stringList, deprecated: "use --root-files.packages", hidden: true })
    .option("root-files-release-type", { deprecated: "use --root-files.release", hidden: true, type: "string" })
    .option("tag-format", {
        describe:
            // eslint-disable-next-line no-template-curly-in-string
            'Format to use for creating tag names. Should include "name" and "version" vars. Default: "${name}@${version}" generates "package-name@1.0.0"',
        type: "string",
    })
    .strict(false)
    .exitProcess(false);

try {
    const parsed = cli.parse(process.argv.slice(2)) as Record<string, unknown> & { help?: boolean; version?: boolean };
    const { help, version, ...options } = parsed;

    // yargs sets dotted options under both spellings; keep the camelCase one
    delete options["root-files"];

    if (options.rootFiles) {
        options.rootFiles = splitRootFilesLists(options.rootFiles as Record<string, unknown>);
    }

    if (Boolean(help) || Boolean(version)) {
        exit(0);
    }

    try {
        await multiSemanticRelease(null, {}, {}, options);
        exit(0);
    } catch (error: unknown) {
        logger.error(`[multi-semantic-release]:`, error);
        exit(1);
    }
} catch (error: unknown) {
    logger.error(`[multi-semantic-release]:`, error);
    exit(1);
}
