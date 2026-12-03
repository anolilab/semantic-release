import { createRequire } from "node:module";

import semrelPkgJson from "semantic-release/package.json" with { type: "json" };
import semver from "semver";
import signale from "signale";
// eslint-disable-next-line e18e/ban-dependencies
import { WritableStreamBuffer } from "stream-buffers";

import logger from "./logger";

type Logger = {
    failure: (...args: unknown[]) => void;
};

type ConfigContext = {
    cwd: string;
    env: Record<string, string>;
    logger: Record<string, unknown>;
    stderr: NodeJS.WriteStream;
    stdout: NodeJS.WriteStream;
};

type SemanticConfig = { options: Record<string, unknown>; plugins: Record<string, unknown> };

type GetConfig = (context: ConfigContext, options: Record<string, unknown>) => Promise<SemanticConfig>;

const { Signale } = signale;

/** semantic-release 26 moved its engine, including the config loader, to `@semantic-release/core`. */
const CORE_MAJOR_VERSION = 26;

const SEMANTIC_RELEASE_PACKAGE_JSON = "semantic-release/package.json";

const SEMANTIC_RELEASE_CORE = "@semantic-release/core";

/** Holds the default plugins semantic-release 26 passes to `resolveConfig()`, which itself only defaults to the commit analyzer. */
const SEMANTIC_RELEASE_CONSTANTS = "./lib/definitions/constants.js";

/**
 * Load semantic-release's config loader for the installed version.
 * `@semantic-release/core` is resolved from semantic-release's own directory, as it is its dependency, not ours.
 * It is ESM, which `require()` loads on the Node.js versions semantic-release 26 supports.
 * @returns A function with the signature of semantic-release's former `lib/get-config.js`.
 */
const loadGetConfig = async (): Promise<GetConfig> => {
    if (semver.major(semrelPkgJson.version) < CORE_MAJOR_VERSION) {
        const { default: getConfig } = await import("semantic-release/lib/get-config.js");

        return getConfig;
    }

    // Require from semantic-release's own package.json, so the lookup also works where pnpm doesn't hoist its dependencies
    const requireFromSemanticRelease = createRequire(createRequire(import.meta.url).resolve(SEMANTIC_RELEASE_PACKAGE_JSON));
    const { resolveConfig } = requireFromSemanticRelease(SEMANTIC_RELEASE_CORE) as {
        resolveConfig: (
            context: ConfigContext,
            options: Record<string, unknown>,
            configOptions: { baseConfig: Record<string, unknown>; buildPlugins: boolean },
        ) => Promise<SemanticConfig>;
    };
    const { SEMANTIC_RELEASE_DEFAULT_CONFIG } = requireFromSemanticRelease(SEMANTIC_RELEASE_CONSTANTS) as {
        SEMANTIC_RELEASE_DEFAULT_CONFIG: Record<string, unknown>;
    };

    return async (context, options) => await resolveConfig(context, options, { baseConfig: SEMANTIC_RELEASE_DEFAULT_CONFIG, buildPlugins: true });
};

/**
 * Get the release configuration options for a given directory.
 * @param context Object containing cwd, env, and logger properties that are passed to getConfig()
 * @param context.cwd
 * @param context.env
 * @param options Options object for the config.
 * @param context.stderr
 * @param context.stdout
 * @returns Returns what semantic-release's get config returns (object with options and plugins objects).
 * @internal
 */
interface GetConfigSemanticContext {
    cwd: string;
    env: Record<string, string>;
    stderr: NodeJS.WriteStream;
    stdout: NodeJS.WriteStream;
}

const getConfigSemantic = async ({ cwd, env, stderr, stdout }: GetConfigSemanticContext, options: Record<string, unknown>): Promise<SemanticConfig> => {
    try {
        const blackholeBuffer = new WritableStreamBuffer();

        const blackhole = new Signale({ stream: blackholeBuffer as unknown as NodeJS.WriteStream });

        const semanticGetConfig = await loadGetConfig();

        return await semanticGetConfig({ cwd, env, logger: blackhole as unknown as Record<string, unknown>, stderr, stdout }, options);
    } catch (error: unknown) {
        (logger as Logger).failure(`Error in semantic-release getConfig(): %0`, error);

        throw error;
    }
};

export default getConfigSemantic;
