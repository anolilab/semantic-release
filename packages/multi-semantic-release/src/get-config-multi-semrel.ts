import { createRequire } from "node:module";

// eslint-disable-next-line e18e/ban-dependencies
import { cosmiconfig } from "cosmiconfig";
// eslint-disable-next-line you-dont-need-lodash-underscore/cast-array, e18e/ban-dependencies
import { castArray } from "lodash-es";
import resolveFrom from "resolve-from";

import type { Flags, MultiReleaseConfig } from "./types";
import mergeConfig from "./utils/merge-config";
import normalizeRootFilesOptions from "./utils/normalize-root-files-options";

const CONFIG_NAME = "multi-release";
const CONFIG_FILES = [
    "package.json",
    `.${CONFIG_NAME}rc`,
    `.${CONFIG_NAME}rc.json`,
    `.${CONFIG_NAME}rc.yaml`,
    `.${CONFIG_NAME}rc.yml`,
    `.${CONFIG_NAME}rc.js`,
    `.${CONFIG_NAME}rc.cjs`,
    `.${CONFIG_NAME}rc.mjs`,
    `${CONFIG_NAME}.config.js`,
    `${CONFIG_NAME}.config.cjs`,
    `${CONFIG_NAME}.config.mjs`,
];

/**
 * Get the multi semantic release configuration options for a given directory.
 * @param cwd The directory to search.
 * @param cliOptions cli supplied options.
 * @returns The found configuration option
 * @internal
 */
const getConfigMultiSemrel = async (cwd: string, cliOptions: Flags): Promise<MultiReleaseConfig> => {
    const searchResult = await cosmiconfig(CONFIG_NAME, { searchPlaces: CONFIG_FILES }).search(cwd);
    const config = (searchResult?.config ?? {}) as Record<string, unknown>;
    const { extends: extendPaths, ...rest } = config;

    let options: MultiReleaseConfig = normalizeRootFilesOptions(rest);

    if (extendPaths) {
        const require = createRequire(import.meta.url);
        // eslint-disable-next-line unicorn/no-array-reduce
        const extendedOptions: MultiReleaseConfig = castArray(extendPaths as string | string[]).reduce<MultiReleaseConfig>(
            (result: MultiReleaseConfig, extendPath: string) => {
                // eslint-disable-next-line import/no-dynamic-require
                const extendsOptions: MultiReleaseConfig = require(resolveFrom(cwd, extendPath)) as MultiReleaseConfig;

                return mergeConfig(result, normalizeRootFilesOptions(extendsOptions));
            },
            {},
        );

        options = mergeConfig(options, extendedOptions);
    }

    options = mergeConfig(
        {
            branches: undefined,
            ci: undefined,
            debug: false,
            deps: {
                bump: "override" as const,
                prefix: "",
                release: "patch" as const,
            },
            dryRun: undefined,
            firstParent: false,
            ignorePackages: [],
            ignorePrivate: true,
            logLevel: "info",
            publishConcurrency: 1,
            rootFiles: {
                files: [],
                packages: [],
                release: "patch" as const,
                scope: "all" as const,
            },
            sequentialInit: false,
            sequentialPrepare: true,
            silent: false,
            // eslint-disable-next-line no-template-curly-in-string
            tagFormat: "${name}@${version}",
        },
        options,
    );

    return mergeConfig(options, normalizeRootFilesOptions(cliOptions));
};

export default getConfigMultiSemrel;
