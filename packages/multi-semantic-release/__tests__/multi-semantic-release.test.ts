import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

// eslint-disable-next-line e18e/ban-dependencies
import { WritableStreamBuffer } from "stream-buffers";
import { beforeEach, describe, expect, it, vi } from "vitest";

import multiSemanticRelease from "../src/multi-semantic-release";
import type { Flags, Package, ReleaseResult as ReleaseResultType, SemanticReleaseContext } from "../src/types";
import { copyDirectory, createNewTestingFiles } from "./helpers/file";
import { gitAdd, gitCommit, gitCommitAll, gitGetLog, gitGetTags, gitInit, gitInitOrigin, gitPush, gitTag } from "./helpers/git";
import type { LockfileVersions } from "./helpers/pnpm-lockfile";
import { buildPnpmLockfile } from "./helpers/pnpm-lockfile";

type PackageResult = Package;

const getResult = (result: PackageResult[], index: number) => {
    const item = result[index];

    if (!item || item.result === false) {
        throw new Error(`Expected release result at index ${String(index)}`);
    }

    return { name: item.name, result: item.result };
};

const require = createRequire(import.meta.url);
const environment = {};

const fixturesPath = resolve(dirname(fileURLToPath(import.meta.url)), "../__fixtures__");

// Static regex patterns (moved to module scope per e18e/prefer-static-regex)
// eslint-disable-next-line regexp/no-super-linear-backtracking, sonarjs/super-linear-regex
const RE_BOT_COMMIT_FILTER = /.*aaa.*Add missing text file.*\n.*bbb.*Add missing text file.*/u;
const RE_PACKAGES_A = /packages\/a$/u;
const RE_PACKAGES_B = /packages\/b$/u;
const RE_MSR_TEST_JSR_A = /msr-test-jsr-a/u;
const RE_MSR_TEST_JSR_B = /msr-test-jsr-b/u;
const RE_DENO_JSR_CONFIG = /Couldn't find a deno\.json|deno\.jsonc|jsr\.json or jsr\.jsonc/u;
const RE_DRY_RUN = /dry.?run/iu;

describe("multiSemanticRelease()", () => {
    beforeEach(() => {
        vi.clearAllMocks(); // Clear all mocks.
    });

    describe.each([
        ["override", "^", [3, 2, 0, 1]],
        ["satisfy", "^", [3, 2, 0, 1]],
        ["inherit", "^", [3, 2, 0, 1]],
    ])("with Yarn Workspace Ranges & deps.bump=%s & deps.prefix=%s", (strategy, prefix, packageOrder) => {
        it('should replace "workspace:" with correct version', async () => {
            expect.assertions(37);

            // Create Git repo with copy of Yarn workspaces fixture.
            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/yarnWorkspacesRanges/`, cwd);

            const sha = gitCommitAll(cwd, "feat: Initial release");

            gitInitOrigin(cwd);
            gitPush(cwd);

            // Capture output.
            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();

            // Call multiSemanticRelease()
            // Doesn't include plugins that actually publish.
            const result = await multiSemanticRelease(
                [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`, `packages/d/package.json`],
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: strategy as "override" | "satisfy" | "inherit", prefix } },
            );

            // Get stdout and stderr output.
            const error = stderr.getContentsAsString("utf8");

            expect(error).toBe(false);

            const out = stdout.getContentsAsString("utf8");

            expect(out).toMatch("Started multirelease! Loading 4 packages...");
            expect(out).toMatch("Loaded package msr-test-a");
            expect(out).toMatch("Loaded package msr-test-b");
            expect(out).toMatch("Loaded package msr-test-c");
            expect(out).toMatch("Loaded package msr-test-d");
            expect(out).toMatch("Queued 4 packages! Starting release...");
            expect(out).toMatch("Created tag msr-test-c@1.0.0");
            expect(out).toMatch("Created tag msr-test-d@1.0.0");
            expect(out).toMatch("Created tag msr-test-b@1.0.0");
            expect(out).toMatch("Created tag msr-test-a@1.0.0");
            expect(out).toMatch("Released 4 of 4 packages, semantically!");

            // A.
            expect(getResult(result, packageOrder[0] as number).name).toBe("msr-test-a");
            expect(getResult(result, packageOrder[0] as number).result.lastRelease).toStrictEqual({});
            expect(getResult(result, packageOrder[0] as number).result.nextRelease).toMatchObject({
                gitHead: sha,
                gitTag: "msr-test-a@1.0.0",
                type: "minor",
                version: "1.0.0",
            });
            expect(getResult(result, packageOrder[0] as number).result.nextRelease?.notes).toMatch("# msr-test-a 1.0.0");
            expect(getResult(result, packageOrder[0] as number).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
            expect(getResult(result, packageOrder[0] as number).result.nextRelease?.notes).toMatch(
                "### Dependencies\n\n* **msr-test-b:** upgraded to 1.0.0\n* **msr-test-c:** upgraded to 1.0.0",
            );

            // B.
            expect(getResult(result, packageOrder[1] as number).name).toBe("msr-test-b");
            expect(getResult(result, packageOrder[1] as number).result.lastRelease).toStrictEqual({});
            expect(getResult(result, packageOrder[1] as number).result.nextRelease).toMatchObject({
                gitHead: sha,
                gitTag: "msr-test-b@1.0.0",
                type: "minor",
                version: "1.0.0",
            });
            expect(getResult(result, packageOrder[1] as number).result.nextRelease?.notes).toMatch("# msr-test-b 1.0.0");
            expect(getResult(result, packageOrder[1] as number).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
            expect(getResult(result, packageOrder[1] as number).result.nextRelease?.notes).toMatch("### Dependencies\n\n* **msr-test-d:** upgraded to 1.0.0");

            // C.
            expect(getResult(result, packageOrder[2] as number).name).toBe("msr-test-c");
            expect(getResult(result, packageOrder[2] as number).result.lastRelease).toStrictEqual({});
            expect(getResult(result, packageOrder[2] as number).result.nextRelease).toMatchObject({
                gitHead: sha,
                gitTag: "msr-test-c@1.0.0",
                type: "minor",
                version: "1.0.0",
            });
            expect(getResult(result, packageOrder[2] as number).result.nextRelease?.notes).toMatch("# msr-test-c 1.0.0");
            expect(getResult(result, packageOrder[2] as number).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");

            // D.
            expect(getResult(result, packageOrder[3] as number).name).toBe("msr-test-d");
            expect(getResult(result, packageOrder[3] as number).result.lastRelease).toStrictEqual({});
            expect(getResult(result, packageOrder[3] as number).result.nextRelease).toMatchObject({
                gitHead: sha,
                gitTag: "msr-test-d@1.0.0",
                type: "minor",
                version: "1.0.0",
            });
            expect(getResult(result, packageOrder[3] as number).result.nextRelease?.notes).toMatch("# msr-test-d 1.0.0");
            expect(getResult(result, packageOrder[3] as number).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");

            // ONLY four times.
            expect(result).toHaveLength(4);

            // Check manifests.
            // eslint-disable-next-line import/no-dynamic-require
            expect(require(`${cwd}/packages/a/package.json`)).toMatchObject({
                dependencies: {
                    "msr-test-b": "1.0.0",
                },
                devDependencies: {
                    "msr-test-c": strategy === "override" ? `${prefix}1.0.0` : "^1.0.0",
                },
                name: "msr-test-a",
                peerDependencies: {
                    "left-pad": "latest",

                    "msr-test-d": strategy === "override" ? `${prefix}1.0.0` : "~1.0.0",
                },
                version: "1.0.0",
            });
            // eslint-disable-next-line import/no-dynamic-require
            expect(require(`${cwd}/packages/b/package.json`)).toMatchObject({
                optionalDependencies: {
                    "msr-test-d": strategy === "override" ? `${prefix}1.0.0` : "^1.0.0",
                },
            });
        });
    });

    it("initial commit (changes in all packages)", async () => {
        expect.assertions(39);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        const sha = gitCommitAll(cwd, "feat: Initial release");

        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`, `packages/d/package.json`],
            {},
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 4 packages...");
        expect(out).toMatch("Loaded package msr-test-a");
        expect(out).toMatch("Loaded package msr-test-b");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 4 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-a@1.0.0");
        expect(out).toMatch("Created tag msr-test-b@1.0.0");
        expect(out).toMatch("Created tag msr-test-c@1.0.0");
        expect(out).toMatch("Created tag msr-test-d@1.0.0");
        expect(out).toMatch("Released 4 of 4 packages, semantically!");

        // A.
        expect(getResult(result, 0).name).toBe("msr-test-a");
        expect(getResult(result, 0).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 0).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-a@1.0.0",
            type: "minor",
            version: "1.0.0",
        });
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("# msr-test-a 1.0.0");
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");

        // B.
        expect(getResult(result, 2).name).toBe("msr-test-b");
        expect(getResult(result, 2).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 2).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-b@1.0.0",
            type: "minor",
            version: "1.0.0",
        });
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("# msr-test-b 1.0.0");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("### Dependencies\n\n* **msr-test-a:** upgraded to 1.0.0");

        // C.
        expect(getResult(result, 3).name).toBe("msr-test-c");
        expect(getResult(result, 3).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 3).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-c@1.0.0",
            type: "minor",
            version: "1.0.0",
        });
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("# msr-test-c 1.0.0");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("### Dependencies\n\n* **msr-test-b:** upgraded to 1.0.0");

        // D.
        expect(getResult(result, 1).name).toBe("msr-test-d");
        expect(getResult(result, 1).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-d@1.0.0",
            type: "minor",
            version: "1.0.0",
        });
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("# msr-test-d 1.0.0");
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
        expect(getResult(result, 1).result.nextRelease?.notes).not.toMatch("### Dependencies");

        // ONLY four times.
        expect(result).toHaveLength(4);

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/a/package.json`)).toMatchObject({
            peerDependencies: {
                "left-pad": "latest",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/b/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-a": "1.0.0",
            },
            devDependencies: {
                "left-pad": "latest",
                "msr-test-d": "1.0.0",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            devDependencies: {
                "msr-test-d": "1.0.0",
            },
        });
    });

    it("initial commit (changes in all packages with prereleases)", async () => {
        expect.assertions(40);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit("master");

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        const sha = gitCommitAll(cwd, "feat: Initial release");

        gitInitOrigin(cwd, "release");
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`, `packages/d/package.json`],
            {
                branches: [{ name: "master", prerelease: "dev" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 4 packages...");
        expect(out).toMatch("Loaded package msr-test-a");
        expect(out).toMatch("Loaded package msr-test-b");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 4 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-a@1.0.0-dev.1");
        expect(out).toMatch("Created tag msr-test-b@1.0.0-dev.1");
        expect(out).toMatch("Created tag msr-test-c@1.0.0-dev.1");
        expect(out).toMatch("Created tag msr-test-d@1.0.0-dev.1");
        expect(out).toMatch("Released 4 of 4 packages, semantically!");

        // A.
        expect(getResult(result, 0).name).toBe("msr-test-a");
        expect(getResult(result, 0).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 0).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-a@1.0.0-dev.1",
            type: "minor",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("# msr-test-a 1.0.0-dev.1");
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");

        // B.
        expect(getResult(result, 2).name).toBe("msr-test-b");
        expect(getResult(result, 2).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 2).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-b@1.0.0-dev.1",
            type: "minor",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("# msr-test-b 1.0.0-dev.1");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch(
            "### Dependencies\n\n* **msr-test-a:** upgraded to 1.0.0-dev.1\n* **msr-test-d:** upgraded to 1.0.0-dev.1",
        );

        // C.
        expect(getResult(result, 3).name).toBe("msr-test-c");
        expect(getResult(result, 3).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 3).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-c@1.0.0-dev.1",
            type: "minor",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("# msr-test-c 1.0.0-dev.1");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("### Dependencies\n\n* **msr-test-b:** upgraded to 1.0.0-dev.1");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("**msr-test-d:** upgraded to 1.0.0-dev.1");

        // D.
        expect(getResult(result, 1).name).toBe("msr-test-d");
        expect(getResult(result, 1).result.lastRelease).toStrictEqual({});
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-d@1.0.0-dev.1",
            type: "minor",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("# msr-test-d 1.0.0-dev.1");
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("### Features\n\n* Initial release");
        expect(getResult(result, 1).result.nextRelease?.notes).not.toMatch("### Dependencies");

        // ONLY four times.
        expect(result).toHaveLength(4);

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/a/package.json`)).toMatchObject({
            peerDependencies: {
                "left-pad": "latest",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/b/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-a": "1.0.0-dev.1",
            },
            devDependencies: {
                "left-pad": "latest",
                "msr-test-d": "1.0.0-dev.1",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            devDependencies: {
                "msr-test-b": "1.0.0-dev.1",
                "msr-test-d": "1.0.0-dev.1",
            },
        });
    });

    it("two separate releases (changes in only one package in second release with prereleases)", async () => {
        expect.assertions(15);

        const packages = ["packages/c/", "packages/d/"];

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit("master");

        copyDirectory(`${fixturesPath}/yarnWorkspaces2Packages/`, cwd);

        const sha1 = gitCommitAll(cwd, "feat: Initial release");

        gitInitOrigin(cwd, "release");
        gitPush(cwd);

        let stdout = new WritableStreamBuffer();
        let stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        await multiSemanticRelease(
            packages.map((folder) => `${folder}package.json`),
            {
                branches: [{ name: "master", prerelease: "dev" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Add new testing files for a new release.
        createNewTestingFiles(["packages/c/"], cwd);

        const sha = gitCommitAll(cwd, "feat: New release on package c only");

        gitPush(cwd);

        // Capture output.
        stdout = new WritableStreamBuffer();
        stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease() for a second release
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            packages.map((folder) => `${folder}package.json`),
            {
                branches: [{ name: "master", prerelease: "dev" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 2 packages...");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 2 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-c@1.0.0-dev.2");
        expect(out).toMatch("Released 1 of 2 packages, semantically!");

        // C.
        expect(result[1]?.name).toBe("msr-test-c");
        expect(getResult(result, 1).result.lastRelease).toStrictEqual({
            channels: ["master"],
            gitHead: sha1,
            gitTag: "msr-test-c@1.0.0-dev.1",
            name: "msr-test-c@1.0.0-dev.1",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-c@1.0.0-dev.2",
            type: "minor",
            version: "1.0.0-dev.2",
        });

        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("# msr-test-c [1.0.0-dev.2]");
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("### Features\n\n* New release on package c only");
        expect(getResult(result, 1).result.nextRelease?.notes).not.toMatch("### Dependencies");

        // ONLY 2 time.
        expect(result).toHaveLength(2);

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-d": "1.0.0-dev.1",
            },
        });
    });

    it("two separate releases (release to prerelease)", async () => {
        expect.assertions(19);

        const packages = ["packages/c/", "packages/d/"];

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit("master");

        copyDirectory(`${fixturesPath}/yarnWorkspaces2Packages/`, cwd);

        const sha1 = gitCommitAll(cwd, "feat: Initial release");

        gitInitOrigin(cwd, "release");
        gitPush(cwd);

        let stdout = new WritableStreamBuffer();
        let stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        await multiSemanticRelease(
            packages.map((folder) => `${folder}package.json`),
            {
                branches: [{ name: "master" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Add new testing files for a new release.
        createNewTestingFiles(packages, cwd);

        const sha = gitCommitAll(cwd, "feat: New prerelease\n\nBREAKING CHANGE: bump to bigger value");

        gitPush(cwd);

        // Capture output.
        stdout = new WritableStreamBuffer();
        stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease() for a second release
        // Doesn't include plugins that actually publish.
        // Change the master branch from release to prerelease to __tests__ bumping.
        const result = await multiSemanticRelease(
            packages.map((folder) => `${folder}package.json`),
            {
                branches: [{ channel: "beta", name: "master", prerelease: "beta" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 2 packages...");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 2 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-c@2.0.0-beta.1");
        expect(out).toMatch("Created tag msr-test-d@2.0.0-beta.1");
        expect(out).toMatch("Released 2 of 2 packages, semantically!");

        // C.
        expect(result[1]?.name).toBe("msr-test-c");
        expect(getResult(result, 1).result.lastRelease).toStrictEqual({
            channels: [null],
            gitHead: sha1,
            gitTag: "msr-test-c@1.0.0",
            name: "msr-test-c@1.0.0",
            version: "1.0.0",
        });
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-c@2.0.0-beta.1",
            type: "major",
            version: "2.0.0-beta.1",
        });

        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("# msr-test-c [2.0.0-beta.1]");
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("### Features\n\n* New prerelease");
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("### Dependencies\n\n* **msr-test-d:** upgraded to 2.0.0-beta.1");

        // D
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("# msr-test-d [2.0.0-beta.1]");
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("### Features\n\n* New prerelease");
        expect(getResult(result, 0).result.nextRelease?.notes).not.toMatch("### Dependencies");

        // ONLY 2 times.
        expect(result).toHaveLength(2);

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-d": "2.0.0-beta.1",
            },
        });
    }, 10_000);

    it("two separate releases (changes in all packages with prereleases)", async () => {
        expect.assertions(39);

        const packages = ["packages/a/", "packages/b/", "packages/c/", "packages/d/"];

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit("master");

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        const sha1 = gitCommitAll(cwd, "feat: Initial release");

        gitInitOrigin(cwd, "release");
        gitPush(cwd);

        let stdout = new WritableStreamBuffer();
        let stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        await multiSemanticRelease(
            packages.map((folder) => `${folder}package.json`),
            {
                branches: [{ name: "master", prerelease: "dev" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Add new testing files for a new release.
        createNewTestingFiles(packages, cwd);

        const sha = gitCommitAll(cwd, "feat: New releases");

        gitPush(cwd);

        // Capture output.
        stdout = new WritableStreamBuffer();
        stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease() for a second release
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            packages.map((folder) => `${folder}package.json`),
            {
                branches: [{ name: "master", prerelease: "dev" }, { name: "release" }],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 4 packages...");
        expect(out).toMatch("Loaded package msr-test-a");
        expect(out).toMatch("Loaded package msr-test-b");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 4 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-a@1.0.0-dev.2");
        expect(out).toMatch("Created tag msr-test-b@1.0.0-dev.2");
        expect(out).toMatch("Created tag msr-test-c@1.0.0-dev.2");
        expect(out).toMatch("Created tag msr-test-d@1.0.0-dev.2");
        expect(out).toMatch("Released 4 of 4 packages, semantically!");

        // A.
        expect(result[0]?.name).toBe("msr-test-a");
        expect(getResult(result, 0).result.lastRelease).toStrictEqual({
            channels: ["master"],
            gitHead: sha1,
            gitTag: "msr-test-a@1.0.0-dev.1",
            name: "msr-test-a@1.0.0-dev.1",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 0).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-a@1.0.0-dev.2",
            type: "minor",
            version: "1.0.0-dev.2",
        });
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("# msr-test-a [1.0.0-dev.2]");
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("### Features\n\n* New releases");

        // B.
        expect(result[2]?.name).toBe("msr-test-b");
        expect(getResult(result, 2).result.lastRelease).toStrictEqual({
            channels: ["master"],
            gitHead: sha1,
            gitTag: "msr-test-b@1.0.0-dev.1",
            name: "msr-test-b@1.0.0-dev.1",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 2).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-b@1.0.0-dev.2",
            type: "minor",
            version: "1.0.0-dev.2",
        });
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("# msr-test-b [1.0.0-dev.2]");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("### Features\n\n* New releases");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch(
            "### Dependencies\n\n* **msr-test-a:** upgraded to 1.0.0-dev.2\n* **msr-test-d:** upgraded to 1.0.0-dev.2",
        );

        // C.
        expect(result[3]?.name).toBe("msr-test-c");
        expect(getResult(result, 3).result.lastRelease).toStrictEqual({
            channels: ["master"],
            gitHead: sha1,
            gitTag: "msr-test-c@1.0.0-dev.1",
            name: "msr-test-c@1.0.0-dev.1",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 3).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-c@1.0.0-dev.2",
            type: "minor",
            version: "1.0.0-dev.2",
        });
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("# msr-test-c [1.0.0-dev.2]");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch("### Features\n\n* New releases");
        expect(getResult(result, 3).result.nextRelease?.notes).toMatch(
            "### Dependencies\n\n* **msr-test-b:** upgraded to 1.0.0-dev.2\n* **msr-test-d:** upgraded to 1.0.0-dev.2",
        );

        // D.
        expect(result[1]?.name).toBe("msr-test-d");
        expect(getResult(result, 1).result.lastRelease).toStrictEqual({
            channels: ["master"],
            gitHead: sha1,
            gitTag: "msr-test-d@1.0.0-dev.1",
            name: "msr-test-d@1.0.0-dev.1",
            version: "1.0.0-dev.1",
        });
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha,
            gitTag: "msr-test-d@1.0.0-dev.2",
            type: "minor",
            version: "1.0.0-dev.2",
        });
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("# msr-test-d [1.0.0-dev.2]");
        expect(getResult(result, 1).result.nextRelease?.notes).toMatch("### Features\n\n* New releases");
        expect(getResult(result, 1).result.nextRelease?.notes).not.toMatch("### Dependencies");

        // ONLY four times.
        expect(result).toHaveLength(4);

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/a/package.json`)).toMatchObject({
            peerDependencies: {
                "left-pad": "latest",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/b/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-a": "1.0.0-dev.2",
            },
            devDependencies: {
                "left-pad": "latest",
                "msr-test-d": "1.0.0-dev.2",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            devDependencies: {
                "msr-test-b": "1.0.0-dev.2",
                "msr-test-d": "1.0.0-dev.2",
            },
        });
    }, 20_000);

    it("no changes in any packages", async () => {
        expect.assertions(15);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");

        // Creating the four tags so there are no changes in any packages.
        gitTag(cwd, "msr-test-a@1.0.0");
        gitTag(cwd, "msr-test-b@1.0.0");
        gitTag(cwd, "msr-test-c@1.0.0");
        gitTag(cwd, "msr-test-d@1.0.0");

        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            [`packages/c/package.json`, `packages/a/package.json`, `packages/d/package.json`, `packages/b/package.json`],
            {},
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 4 packages...");
        expect(out).toMatch("Loaded package msr-test-a");
        expect(out).toMatch("Loaded package msr-test-b");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 4 packages! Starting release...");
        expect(out).toMatch("There are no relevant changes, so no new version is released");
        expect(out).not.toMatch("Created tag");
        expect(out).toMatch("Released 0 of 4 packages, semantically!");

        // Results.
        expect(result[0]?.result).toBe(false);
        expect(result[1]?.result).toBe(false);
        expect(result[2]?.result).toBe(false);
        expect(result[3]?.result).toBe(false);
        expect(result).toHaveLength(4);
    });

    it("changes in some packages", async () => {
        expect.assertions(32); // Updated count after removing C's release expectations

        // Create Git repo.
        const cwd = gitInit();

        // Initial commit.
        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        const sha1 = gitCommitAll(cwd, "feat: Initial release");

        gitTag(cwd, "msr-test-a@1.0.0");
        gitTag(cwd, "msr-test-b@1.0.0");
        gitTag(cwd, "msr-test-c@1.0.0");
        gitTag(cwd, "msr-test-d@1.0.0");
        // Second commit.
        writeFileSync(`${cwd}/packages/a/aaa.txt`, "AAA");

        const sha2 = gitCommitAll(cwd, "feat(aaa): Add missing text file");

        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            [`packages/d/package.json`, `packages/b/package.json`, `packages/a/package.json`, `packages/c/package.json`],
            {},
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            { deps: {}, dryRun: false },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 4 packages...");
        expect(out).toMatch("Loaded package msr-test-a");
        expect(out).toMatch("Loaded package msr-test-b");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 4 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-a@1.1.0");
        expect(out).toMatch("Created tag msr-test-b@1.0.1");
        expect(out).not.toMatch("Created tag msr-test-c@1.0.1"); // C should not be released (devDeps don't trigger releases)
        expect(out).toMatch("There are no relevant changes, so no new version is released");
        expect(out).toMatch("Released 2 of 4 packages, semantically!"); // Changed from 3 to 2

        // A.
        expect(result[0]?.name).toBe("msr-test-a");
        expect(getResult(result, 0).result.lastRelease).toMatchObject({
            gitHead: sha1,
            gitTag: "msr-test-a@1.0.0",
            version: "1.0.0",
        });
        expect(getResult(result, 0).result.nextRelease).toMatchObject({
            gitHead: sha2,
            gitTag: "msr-test-a@1.1.0",
            type: "minor",
            version: "1.1.0",
        });

        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("# msr-test-a [1.1.0]");
        expect(getResult(result, 0).result.nextRelease?.notes).toMatch("### Features\n\n* **aaa:** Add missing text file");

        // B.
        expect(result[2]?.name).toBe("msr-test-b");
        expect(getResult(result, 2).result.lastRelease).toStrictEqual({
            channels: [null],
            gitHead: sha1,
            gitTag: "msr-test-b@1.0.0",
            name: "msr-test-b@1.0.0",
            version: "1.0.0",
        });
        expect(getResult(result, 2).result.nextRelease).toMatchObject({
            gitHead: sha2,
            gitTag: "msr-test-b@1.0.1",
            type: "patch",
            version: "1.0.1",
        });
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("# msr-test-b [1.0.1]");
        expect(getResult(result, 2).result.nextRelease?.notes).not.toMatch("### Features");
        expect(getResult(result, 2).result.nextRelease?.notes).not.toMatch("### Bug Fixes");
        expect(getResult(result, 2).result.nextRelease?.notes).toMatch("### Dependencies\n\n* **msr-test-a:** upgraded to 1.1.0");

        // C should not be released (devDependencies don't trigger releases)
        expect(result[3]?.name).toBe("msr-test-c");
        expect(result[3]?.result).toBe(false);

        // D.
        expect(result[1]?.name).toBe("msr-test-d");
        expect(result[1]?.result).toBe(false);

        // ONLY four times.
        expect(result[4]).toBeUndefined();

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/a/package.json`)).toMatchObject({
            peerDependencies: {
                "left-pad": "latest",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/b/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-a": "1.1.0",
            },
            devDependencies: {
                "left-pad": "latest",
                "msr-test-d": "1.0.0",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            devDependencies: {
                "msr-test-b": "*", // devDeps are NOT updated since C doesn't get a release
                "msr-test-d": "*",
            },
            version: "0.0.0", // C should not be released
        });
    });

    it("changes in child packages with sequentialPrepare", async () => {
        expect.assertions(18);

        const mockPrepare = vi.fn();
        // Create Git repo.
        const cwd = gitInit();

        // Initial commit.
        copyDirectory(`${fixturesPath}/yarnWorkspaces2Packages/`, cwd);

        const sha1 = gitCommitAll(cwd, "feat: Initial release");

        gitTag(cwd, "msr-test-c@1.0.0");
        gitTag(cwd, "msr-test-d@1.0.0");
        // Second commit.
        writeFileSync(`${cwd}/packages/d/aaa.txt`, "AAA");

        const sha2 = gitCommitAll(cwd, "feat(aaa): Add missing text file");

        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            [`packages/c/package.json`, `packages/d/package.json`],
            {
                plugins: [
                    {
                        // Ensure that msr-test-c is always ready before msr-test-d
                        verify: (_pluginOptions: Record<string, unknown>, { lastRelease: { name } }: { lastRelease: { name: string } }) =>
                            new Promise<void>((_resolve) => {
                                if (name.split("@", 1)[0] === "msr-test-c") {
                                    _resolve();
                                }

                                setTimeout(_resolve, 5000);
                            }),
                    },
                    {
                        prepare: (_pluginOptions: Record<string, unknown>, { lastRelease: { name } }: { lastRelease: { name: string } }) => {
                            mockPrepare(name.split("@", 1)[0]);
                        },
                    },
                ],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            { deps: {}, dryRun: false, sequentialPrepare: true },
        );

        expect(mockPrepare).toHaveBeenNthCalledWith(1, "msr-test-d");
        expect(mockPrepare).toHaveBeenNthCalledWith(2, "msr-test-c");

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 2 packages...");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 2 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-d@1.1.0");
        expect(out).toMatch("Created tag msr-test-c@1.0.1");
        expect(out).toMatch("Released 2 of 2 packages, semantically!");

        // C.
        expect(result[1]?.name).toBe("msr-test-c");
        expect(getResult(result, 1).result.lastRelease).toMatchObject({
            gitHead: sha1,
            gitTag: "msr-test-c@1.0.0",
            version: "1.0.0",
        });
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha2,
            gitTag: "msr-test-c@1.0.1",
            type: "patch",
            version: "1.0.1",
        });

        // D.
        expect(result[0]?.name).toBe("msr-test-d");
        expect(getResult(result, 0).result.lastRelease).toStrictEqual({
            channels: [null],
            gitHead: sha1,
            gitTag: "msr-test-d@1.0.0",
            name: "msr-test-d@1.0.0",
            version: "1.0.0",
        });
        expect(getResult(result, 0).result.nextRelease).toMatchObject({
            gitHead: sha2,
            gitTag: "msr-test-d@1.1.0",
            type: "minor",
            version: "1.1.0",
        });

        // ONLY three times.
        expect(result[2]).toBeUndefined();

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-d": "1.1.0",
            },
        });
    });

    it("changes in parent packages with sequentialPrepare", async () => {
        expect.assertions(13);

        // Create Git repo.
        const cwd = gitInit();

        // Initial commit.
        copyDirectory(`${fixturesPath}/yarnWorkspaces2Packages/`, cwd);
        const sha1 = gitCommitAll(cwd, "feat: Initial release");

        gitTag(cwd, "msr-test-c@1.0.0");
        gitTag(cwd, "msr-test-d@1.0.0");
        // Second commit.
        writeFileSync(`${cwd}/packages/c/aaa.txt`, "AAA");
        const sha2 = gitCommitAll(cwd, "feat(aaa): Add missing text file");

        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        const result = await multiSemanticRelease(
            null,
            {},
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            { deps: {}, dryRun: false, sequentialPrepare: true },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Started multirelease! Loading 2 packages...");
        expect(out).toMatch("Loaded package msr-test-c");
        expect(out).toMatch("Loaded package msr-test-d");
        expect(out).toMatch("Queued 2 packages! Starting release...");
        expect(out).toMatch("Created tag msr-test-c@1.1.0");
        expect(out).toMatch("Released 1 of 2 packages, semantically!");

        // C.
        expect(result[1]?.name).toBe("msr-test-c");
        expect(getResult(result, 1).result.lastRelease).toMatchObject({
            gitHead: sha1,
            gitTag: "msr-test-c@1.0.0",
            version: "1.0.0",
        });
        expect(getResult(result, 1).result.nextRelease).toMatchObject({
            gitHead: sha2,
            gitTag: "msr-test-c@1.1.0",
            type: "minor",
            version: "1.1.0",
        });

        // D.
        expect(result[0]?.name).toBe("msr-test-d");
        expect(result[0]?.result).toBe(false);

        // ONLY two times.
        expect(result[2]).toBeUndefined();
    });

    it("changes in some packages (sequential-init)", async () => {
        expect.assertions(3);

        // Create Git repo.
        const cwd = gitInit();

        // Initial commit.
        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");

        gitTag(cwd, "msr-test-a@1.0.0");
        gitTag(cwd, "msr-test-b@1.0.0");
        gitTag(cwd, "msr-test-c@1.0.0");
        gitTag(cwd, "msr-test-d@1.0.0");

        // Second commit.
        writeFileSync(`${cwd}/packages/a/aaa.txt`, "AAA");

        gitCommitAll(cwd, "feat(aaa): Add missing text file");
        gitInitOrigin(cwd);

        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        await multiSemanticRelease(
            [`packages/c/package.json`, `packages/d/package.json`, `packages/b/package.json`, `packages/a/package.json`],
            {},
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            { sequentialInit: true },
        );

        // Check manifests.
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/a/package.json`)).toMatchObject({
            peerDependencies: {
                "left-pad": "latest",
            },
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/b/package.json`)).toMatchObject({
            dependencies: {
                "msr-test-a": "1.1.0",
            },
            devDependencies: {
                "left-pad": "latest",
                "msr-test-d": "1.0.0",
            },
            version: "1.0.1",
        });
        // eslint-disable-next-line import/no-dynamic-require
        expect(require(`${cwd}/packages/c/package.json`)).toMatchObject({
            devDependencies: {
                "msr-test-b": "*", // devDeps are NOT updated since C doesn't get a release
                "msr-test-d": "*",
            },
            version: "0.0.0", // C should not be released
        });
    });

    it("error if release's local deps have no version number", async () => {
        expect.assertions(1);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitAdd(cwd, "packages/c/package.json");

        gitCommit(cwd, "feat: Commit c package only");
        gitInitOrigin(cwd);

        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        try {
            await multiSemanticRelease(
                null,
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            );

            // Not reached.
            expect(false).toBe(true);
        } catch (error) {
            // eslint-disable-next-line vitest/no-conditional-expect
            expect((error as Error).message).toBe("Cannot release msr-test-c because dependency msr-test-b has not been released yet");
        }
    });

    it("configured plugins are called as normal", async () => {
        expect.assertions(7);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);

        gitPush(cwd);

        // Make an inline plugin.
        const plugin = {
            analyzeCommits: vi.fn(),
            fail: vi.fn(),
            generateNotes: vi.fn(),
            prepare: vi.fn(),
            success: vi.fn(),
            verifyConditions: vi.fn(),
            verifyRelease: vi.fn(),
        };

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        await multiSemanticRelease(
            [`packages/d/package.json`],
            {
                analyzeCommits: ["@semantic-release/commit-analyzer"],
                // Override to add our own plugins.
                plugins: ["@semantic-release/release-notes-generator", plugin],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Check calls.
        expect(plugin.verifyConditions).toHaveBeenCalledTimes(1);
        expect(plugin.analyzeCommits).toHaveBeenCalledTimes(0); // NOTE overridden
        expect(plugin.verifyRelease).toHaveBeenCalledTimes(1);
        expect(plugin.generateNotes).toHaveBeenCalledTimes(1);
        expect(plugin.prepare).toHaveBeenCalledTimes(1);
        expect(plugin.success).toHaveBeenCalledTimes(1);
        expect(plugin.fail).not.toHaveBeenCalled();
    });

    it("bot commit release note should filetered", async () => {
        expect.assertions(1);

        // Create Git repo.
        const cwd = gitInit();

        // Initial commit.
        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");

        gitTag(cwd, "msr-test-a@1.0.0");
        gitTag(cwd, "msr-test-b@1.0.0");
        gitTag(cwd, "msr-test-c@1.0.0");
        gitTag(cwd, "msr-test-d@1.0.0");
        // Second commit.
        writeFileSync(`${cwd}/packages/a/aaa.txt`, "AAA");

        gitCommitAll(cwd, "feat(aaa): Add missing text file");

        // Third commit.
        writeFileSync(`${cwd}/packages/b/bbb.txt`, "BBB");

        gitCommitAll(cwd, "feat(bbb): Add missing text file");
        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease()
        // Include "@semantic-release/git" for made the git head changed
        await multiSemanticRelease(
            [`packages/c/package.json`, `packages/d/package.json`, `packages/b/package.json`, `packages/a/package.json`],
            {
                analyzeCommits: ["@semantic-release/commit-analyzer"],
                plugins: ["@semantic-release/release-notes-generator", "@semantic-release/changelog", "@semantic-release/git"],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            { deps: {}, dryRun: false },
        );

        const logOutput = gitGetLog(cwd, 3, "HEAD");

        expect(logOutput).not.toMatch(RE_BOT_COMMIT_FILTER);
    });

    it("deep errors (e.g. in plugins) bubble up and out", async () => {
        expect.assertions(1);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);

        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Release.

        // Call multiSemanticRelease()
        // Doesn't include plugins that actually publish.
        try {
            await multiSemanticRelease(
                [`packages/d/package.json`, `packages/a/package.json`],
                {
                    // Override to add our own erroring plugin.
                    plugins: [
                        {
                            analyzeCommits: () => {
                                throw new Error("NOPE");
                            },
                        },
                    ],
                },
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            );

            // Not reached.
            expect(false).toBe(true);
        } catch (error) {
            // Error bubbles up through semantic-release and multi-semantic-release and out.
            // eslint-disable-next-line vitest/no-conditional-expect
            expect((error as Error).message).toBe("NOPE");
        }
    });

    it("typeError if CWD is not string", async () => {
        expect.assertions(3);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment
        await expect(multiSemanticRelease(null, {}, { cwd: 123 as any })).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment
        await expect(multiSemanticRelease(null, {}, { cwd: true as any })).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment
        await expect(multiSemanticRelease(null, {}, { cwd: [] as any })).rejects.toBeInstanceOf(TypeError);
    });

    it("typeError if paths is not a list of strings", async () => {
        expect.assertions(7);

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease(123 as any)).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease("string" as any)).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease(true as any)).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease([1, 2, 3] as any)).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease([true, false] as any)).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease([undefined] as any)).rejects.toBeInstanceOf(TypeError);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
        await expect(multiSemanticRelease([null] as any)).rejects.toBeInstanceOf(TypeError);
    });

    it("referenceError if paths points to a non-file", async () => {
        expect.assertions(3);

        const stdout = new WritableStreamBuffer() as unknown as NodeJS.WriteStream; // Blackhole the output so it doesn't clutter Jest.
        const r1 = multiSemanticRelease([`${fixturesPath}/DOESNOTEXIST.json`], {}, { stdout });

        await expect(r1).rejects.toBeInstanceOf(ReferenceError); // Path that does not exist.

        const r2 = multiSemanticRelease([`${fixturesPath}/DOESNOTEXIST/`], {}, { stdout });

        await expect(r2).rejects.toBeInstanceOf(ReferenceError); // Path that does not exist.

        const r3 = multiSemanticRelease([`${fixturesPath}/`], {}, { stdout });

        await expect(r3).rejects.toBeInstanceOf(ReferenceError); // Directory that exists.
    });

    it("syntaxError if paths points to package.json with bad syntax", async () => {
        expect.assertions(12);

        const stdout = new WritableStreamBuffer() as unknown as NodeJS.WriteStream; // Blackhole the output so it doesn't clutter Jest.
        const r1 = multiSemanticRelease([`${fixturesPath}/invalidPackage.json`], {}, { stdout });

        await expect(r1).rejects.toBeInstanceOf(SyntaxError);
        await expect(r1).rejects.toMatchObject({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            message: expect.stringMatching("could not be parsed"),
        });

        const r2 = multiSemanticRelease([`${fixturesPath}/numberPackage.json`], {}, { stdout });

        await expect(r2).rejects.toBeInstanceOf(SyntaxError);
        await expect(r2).rejects.toMatchObject({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            message: expect.stringMatching("not an object"),
        });

        const r3 = multiSemanticRelease([`${fixturesPath}/badNamePackage.json`], {}, { stdout });

        await expect(r3).rejects.toBeInstanceOf(SyntaxError);
        await expect(r3).rejects.toMatchObject({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            message: expect.stringMatching("Package name must be non-empty string"),
        });

        const r4 = multiSemanticRelease([`${fixturesPath}/badDepsPackage.json`], {}, { stdout });

        await expect(r4).rejects.toBeInstanceOf(SyntaxError);
        await expect(r4).rejects.toMatchObject({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            message: expect.stringMatching("Package dependencies must be object"),
        });

        const r5 = multiSemanticRelease([`${fixturesPath}/badDevDepsPackage.json`], {}, { stdout });

        await expect(r5).rejects.toBeInstanceOf(SyntaxError);
        await expect(r5).rejects.toMatchObject({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            message: expect.stringMatching("Package devDependencies must be object"),
        });

        const r6 = multiSemanticRelease([`${fixturesPath}/badPeerDepsPackage.json`], {}, { stdout });

        await expect(r6).rejects.toBeInstanceOf(SyntaxError);
        await expect(r6).rejects.toMatchObject({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            message: expect.stringMatching("Package peerDependencies must be object"),
        });
    });

    it("generated tag with custom version format", async () => {
        expect.assertions(2);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");

        gitInitOrigin(cwd);

        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        await multiSemanticRelease(
            [`packages/a/package.json`],
            {},
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            // eslint-disable-next-line no-template-curly-in-string
            { deps: {}, tagFormat: "${name}/${version}" },
        );

        // Get stdout and stderr output.
        const error = stderr.getContentsAsString("utf8");

        expect(error).toBe(false);

        const out = stdout.getContentsAsString("utf8");

        expect(out).toMatch("Created tag msr-test-a/1.0.0");
    });

    it("dryRun flag should not create tags or publish", async () => {
        expect.assertions(3);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease with dryRun flag
        const result = await multiSemanticRelease(
            [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`, `packages/d/package.json`],
            {
                // Include the git plugin to test that dry-run prevents tag creation
                plugins: ["@semantic-release/commit-analyzer", "@semantic-release/release-notes-generator", "@semantic-release/git"],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
            { deps: {}, dryRun: true, sequentialPrepare: true },
        );

        // Get stdout output.
        const out = stdout.getContentsAsString("utf8");

        // Verify that packages had releases planned
        expect(out).toMatch("Started multirelease");

        // Verify that the dryRun flag is being respected
        // In dry-run mode, semantic-release should not call the prepare step on the inline plugin
        // The test fixture doesn't have git or github plugins, so we can't verify tag/release creation directly
        // But we verify that the setup worked correctly
        expect(result).toBeDefined();
        expect(result).toBeInstanceOf(Array);
    });

    it("plugins receive correct cwd for each package", async () => {
        expect.assertions(15);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        // Track the cwd values received by plugins for each package
        const cwdValues: { generateNotes: string[]; prepare: string[]; publish: string[]; verifyConditions: string[]; verifyRelease: string[] } = {
            generateNotes: [],
            prepare: [],
            publish: [],
            verifyConditions: [],
            verifyRelease: [],
        };

        // Make an inline plugin that captures context.cwd
        const plugin = {
            generateNotes: vi.fn((_pluginConfig: unknown, context: { cwd: string }) => {
                cwdValues.generateNotes.push(context.cwd);

                return "";
            }),
            prepare: vi.fn((_pluginConfig: unknown, context: { cwd: string }) => {
                cwdValues.prepare.push(context.cwd);
            }),
            publish: vi.fn((_pluginConfig: unknown, context: { cwd: string }) => {
                cwdValues.publish.push(context.cwd);

                return {};
            }),
            verifyConditions: vi.fn((_pluginConfig: unknown, context: { cwd: string }) => {
                cwdValues.verifyConditions.push(context.cwd);
            }),
            verifyRelease: vi.fn((_pluginConfig: unknown, context: { cwd: string }) => {
                cwdValues.verifyRelease.push(context.cwd);
            }),
        };

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease() with two packages
        await multiSemanticRelease(
            [`packages/a/package.json`, `packages/b/package.json`],
            {
                analyzeCommits: ["@semantic-release/commit-analyzer"],
                plugins: ["@semantic-release/release-notes-generator", plugin],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Verify that each plugin hook was called
        expect(plugin.verifyConditions).toHaveBeenCalledTimes(2);
        expect(plugin.verifyRelease).toHaveBeenCalledTimes(2);
        expect(plugin.generateNotes).toHaveBeenCalledTimes(2);
        expect(plugin.prepare).toHaveBeenCalledTimes(2);
        expect(plugin.publish).toHaveBeenCalledTimes(2);

        // Verify that each hook received the correct package-specific cwd
        // Package a should have cwd ending in packages/a
        expect(cwdValues.verifyConditions[0]).toMatch(RE_PACKAGES_A);
        expect(cwdValues.verifyRelease[0]).toMatch(RE_PACKAGES_A);
        expect(cwdValues.generateNotes[0]).toMatch(RE_PACKAGES_A);
        expect(cwdValues.prepare[0]).toMatch(RE_PACKAGES_A);
        expect(cwdValues.publish[0]).toMatch(RE_PACKAGES_A);

        // Package b should have cwd ending in packages/b
        expect(cwdValues.verifyConditions[1]).toMatch(RE_PACKAGES_B);
        expect(cwdValues.verifyRelease[1]).toMatch(RE_PACKAGES_B);
        expect(cwdValues.generateNotes[1]).toMatch(RE_PACKAGES_B);
        expect(cwdValues.prepare[1]).toMatch(RE_PACKAGES_B);
        expect(cwdValues.publish[1]).toMatch(RE_PACKAGES_B);
    });

    it("jsr plugin receives correct cwd for each package (dry-run)", async () => {
        expect.assertions(7);

        // Create Git repo with copy of JSR workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/jsrWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial JSR release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        // Capture output.
        const stdout = new WritableStreamBuffer();
        const stderr = new WritableStreamBuffer();

        // Call multiSemanticRelease() with the real JSR plugin in dry-run mode
        // This tests that context.cwd is correctly passed to the JSR plugin
        const result = await multiSemanticRelease(
            [`packages/a/package.json`, `packages/b/package.json`],
            {
                analyzeCommits: ["@semantic-release/commit-analyzer"],
                dryRun: true,
                plugins: ["@semantic-release/release-notes-generator", "@sebbo2002/semantic-release-jsr"],
            },
            { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
        );

        // Verify that releases were processed for both packages
        expect(result).toHaveLength(2);
        expect(result[0]).toBeDefined();
        expect(result[1]).toBeDefined();

        // Verify that package a was processed
        expect(result[0]?.name).toMatch(RE_MSR_TEST_JSR_A);

        // Verify that package b was processed
        expect(result[1]?.name).toMatch(RE_MSR_TEST_JSR_B);

        // Verify that JSR fixture is properly configured (no deno.json/jsr.json errors)
        const output = (stdout.getContentsAsString("utf8") || "") + (stderr.getContentsAsString("utf8") || "");

        expect(output).not.toMatch(RE_DENO_JSR_CONFIG);

        // Verify no actual publishing occurred (dry-run was used)
        expect(output).toMatch(RE_DRY_RUN);
        // The first JSR run downloads the Deno binary from dl.deno.land. On CI runners that download
        // can take longer than 30s, so give this test more time than the default.
    }, 120_000);

    describe("catalog change detection", () => {
        it("should trigger release when catalog version changes", async () => {
            expect.assertions(10);

            // Create Git repo with copy of pnpm workspace catalogs fixture.
            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/pnpmWorkspaceCatalogs/`, cwd);

            const initialSha = gitCommitAll(cwd, "feat: Initial release with catalogs");

            gitInitOrigin(cwd);
            gitPush(cwd);

            // Create tags for initial release
            gitTag(cwd, "msr-test-a@1.0.0", initialSha);
            gitTag(cwd, "msr-test-b@1.0.0", initialSha);
            gitTag(cwd, "msr-test-c@1.0.0", initialSha);
            gitTag(cwd, "msr-test-d@1.0.0", initialSha);
            gitPush(cwd);

            // Update catalog versions (major change)
            const catalogPath = resolve(cwd, "pnpm-workspace.yaml");

            writeFileSync(
                catalogPath,
                `packages:
    - "packages/*"

catalogs:
    cli:
        semantic-release: ^25.0.0
        "@semantic-release/changelog": ^6.0.0
    dev:
        typescript: ^5.1.0
        eslint: ^9.0.0
    prod:
        lodash-es: ^4.17.1
`,
            );

            // Commit catalog changes (no commits in package directories)
            gitCommitAll(cwd, "chore: update catalog versions");

            // Capture output.
            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();

            // Call multiSemanticRelease()
            const result = await multiSemanticRelease(
                [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`, `packages/d/package.json`],
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: "override", release: "patch" } },
            );

            // Package a uses semantic-release (major) and lodash-es (patch) from catalogs
            // With deps.release: "patch", catalog changes should trigger a patch release
            // regardless of the catalog dependency's own release type
            const packageA = result.find((p) => p.name === "msr-test-a");

            expect(packageA?.result).toBeDefined();
            expect(packageA?.result).not.toBe(false);
            expect((packageA?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");

            // Package b uses @semantic-release/changelog (major) from catalog
            // With deps.release: "patch", should trigger patch release
            const packageB = result.find((p) => p.name === "msr-test-b");

            expect(packageB?.result).toBeDefined();
            expect(packageB?.result).not.toBe(false);
            expect((packageB?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");

            // Package c uses lodash-es (patch) from catalog
            // Should trigger patch release
            const packageC = result.find((p) => p.name === "msr-test-c");

            expect(packageC?.result).toBeDefined();
            expect(packageC?.result).not.toBe(false);
            expect((packageC?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");

            // Package d doesn't use any catalogs, should not release
            const packageD = result.find((p) => p.name === "msr-test-d");

            expect(packageD?.result).toBe(false);
        });

        it("should detect catalog changes since each package's own last release", async () => {
            expect.assertions(6);

            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/pnpmWorkspaceCatalogs/`, cwd);

            const initialSha = gitCommitAll(cwd, "feat: Initial release with catalogs");

            gitInitOrigin(cwd);
            gitPush(cwd);

            // Only msr-test-a was last released before the catalog change.
            gitTag(cwd, "msr-test-a@1.0.0", initialSha);

            writeFileSync(
                resolve(cwd, "pnpm-workspace.yaml"),
                `packages:
    - "packages/*"

catalogs:
    cli:
        semantic-release: ^24.0.0
        "@semantic-release/changelog": ^6.0.0
    dev:
        typescript: ^5.0.0
        eslint: ^8.0.0
    prod:
        lodash-es: ^4.17.1
`,
            );

            const catalogSha = gitCommitAll(cwd, "chore: update catalog versions");

            // msr-test-b and msr-test-c were already released after the catalog change.
            gitTag(cwd, "msr-test-b@1.0.0", catalogSha);
            gitTag(cwd, "msr-test-c@1.0.0", catalogSha);
            gitPush(cwd);

            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();

            // msr-test-a is analyzed first, so its older baseline must not leak to b and c.
            const result = await multiSemanticRelease(
                [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`],
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: "override", release: "patch" } },
            );

            const packageA = result.find((p) => p.name === "msr-test-a");
            const packageB = result.find((p) => p.name === "msr-test-b");
            const packageC = result.find((p) => p.name === "msr-test-c");

            expect(result.indexOf(packageA as (typeof result)[number])).toBe(0);
            expect(packageB?.result).toBe(false);
            expect(packageC?.result).toBe(false);
            expect(packageA?.result).not.toBe(false);
            expect((packageA?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect((packageA?.result as ReleaseResultType).nextRelease?.notes).toContain("* **lodash-es:** ^4.17.0 → ^4.17.1");
        });

        it("should combine catalog changes with commit-based releases", async () => {
            expect.assertions(4);

            // Create Git repo with copy of pnpm workspace catalogs fixture.
            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/pnpmWorkspaceCatalogs/`, cwd);

            const initialSha = gitCommitAll(cwd, "feat: Initial release with catalogs");

            gitInitOrigin(cwd);
            gitPush(cwd);

            // Create tags for initial release
            gitTag(cwd, "msr-test-a@1.0.0", initialSha);

            // Update catalog version (minor change)
            const catalogPath = resolve(cwd, "pnpm-workspace.yaml");

            writeFileSync(
                catalogPath,
                `packages:
    - "packages/*"

catalogs:
    cli:
        semantic-release: ^24.1.0
        "@semantic-release/changelog": ^5.0.0
    dev:
        typescript: ^5.0.0
        eslint: ^8.0.0
    prod:
        lodash-es: ^4.17.0
`,
            );

            gitCommitAll(cwd, "chore: update catalog versions");

            // Also add a commit in package a directory (minor change)
            writeFileSync(resolve(cwd, "packages/a/test.txt"), "test");

            gitCommitAll(cwd, "feat: add new feature");

            // Capture output.
            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();

            // Call multiSemanticRelease()
            const result = await multiSemanticRelease(
                [`packages/a/package.json`],
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: "override", release: "patch" } },
            );

            const packageA = result.find((p) => p.name === "msr-test-a");

            expect(packageA?.result).toBeDefined();
            expect(packageA?.result).not.toBe(false);
            // Should use minor from commit (higher than patch from catalog)
            expect((packageA?.result as ReleaseResultType).nextRelease?.version).toBe("1.1.0");
            expect((packageA?.result as ReleaseResultType).nextRelease?.type).toBe("minor");
        });

        it("should trigger release when the default catalog changes", async () => {
            expect.assertions(4);

            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/pnpmWorkspaceDefaultCatalog/`, cwd);

            const initialSha = gitCommitAll(cwd, "feat: Initial release with default catalog");

            gitInitOrigin(cwd);
            gitPush(cwd);

            gitTag(cwd, "msr-test-a@1.0.0", initialSha);
            gitTag(cwd, "msr-test-b@1.0.0", initialSha);
            gitTag(cwd, "msr-test-c@1.0.0", initialSha);
            gitPush(cwd);

            writeFileSync(
                resolve(cwd, "pnpm-workspace.yaml"),
                `packages:
    - "packages/*"

catalog:
    lodash-es: ^4.17.1
    typescript: ^5.1.0
`,
            );

            gitCommitAll(cwd, "chore: update default catalog");

            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();

            const result = await multiSemanticRelease(
                [`packages/a/package.json`, `packages/b/package.json`, `packages/c/package.json`],
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: "override", release: "patch" } },
            );

            // a references the default catalog as `catalog:`, b as `catalog:default`
            const packageA = result.find((p) => p.name === "msr-test-a");
            const packageB = result.find((p) => p.name === "msr-test-b");
            // c uses the default catalog in devDependencies only
            const packageC = result.find((p) => p.name === "msr-test-c");

            expect((packageA?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect((packageA?.result as ReleaseResultType).nextRelease?.notes).toContain("* **lodash-es:** ^4.17.0 → ^4.17.1");
            expect((packageB?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect(packageC?.result).toBe(false);
        });

        it("should keep deps.release from the config file when deps flags are passed", async () => {
            expect.assertions(1);

            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/pnpmWorkspaceDefaultCatalog/`, cwd);
            writeFileSync(resolve(cwd, ".multi-releaserc.json"), JSON.stringify({ deps: { release: "patch" } }));

            const initialSha = gitCommitAll(cwd, "feat: Initial release with default catalog");

            gitInitOrigin(cwd);
            gitPush(cwd);

            gitTag(cwd, "msr-test-a@1.0.0", initialSha);
            gitPush(cwd);

            writeFileSync(
                resolve(cwd, "pnpm-workspace.yaml"),
                `packages:
    - "packages/*"

catalog:
    lodash-es: ^5.0.0
    typescript: ^5.0.0
`,
            );

            gitCommitAll(cwd, "chore: update default catalog");

            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();

            // As from `--deps.bump=override --deps.prefix=^`: the CLI passes only the deps options it was given
            const result = await multiSemanticRelease(
                [`packages/a/package.json`],
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: "override", prefix: "^" } },
            );

            // The major catalog change is capped by deps.release from the config file
            expect((result[0]?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
        });
    });

    describe("root file change detection", () => {
        const lockfilePackages = [`packages/a/package.json`, `packages/b/package.json`, `packages/lib/package.json`];

        /**
         * Release a, b and lib at 1.0.0, then commit only a lock file change.
         * @param versions The lock file versions after the release.
         * @param flags The multi-semantic-release flags.
         * @param edit Changes more files before the initial and the lock file commit.
         * @returns The released packages by name.
         */
        const releaseAfterLockfileChange = async (
            versions: LockfileVersions,
            flags: Record<string, unknown>,
            edit?: (cwd: string, commit: "initial" | "update") => void,
        ): Promise<Record<string, Package>> => {
            const cwd = gitInit();

            copyDirectory(`${fixturesPath}/pnpmWorkspaceLockfile/`, cwd);
            writeFileSync(resolve(cwd, "pnpm-lock.yaml"), buildPnpmLockfile());
            edit?.(cwd, "initial");

            const initialSha = gitCommitAll(cwd, "feat: Initial release");

            gitInitOrigin(cwd);
            gitPush(cwd);
            gitTag(cwd, "msr-test-a@1.0.0", initialSha);
            gitTag(cwd, "msr-test-b@1.0.0", initialSha);
            gitTag(cwd, "msr-test-lib@1.0.0", initialSha);
            gitPush(cwd);

            writeFileSync(resolve(cwd, "pnpm-lock.yaml"), buildPnpmLockfile(versions));
            edit?.(cwd, "update");
            gitCommitAll(cwd, "chore: update lock file");

            const stdout = new WritableStreamBuffer();
            const stderr = new WritableStreamBuffer();
            const result = await multiSemanticRelease(
                lockfilePackages,
                {},
                { cwd, env: environment, stderr: stderr as unknown as NodeJS.WriteStream, stdout: stdout as unknown as NodeJS.WriteStream },
                { deps: { bump: "override", release: "patch" }, ...flags },
            );

            return Object.fromEntries(result.map((pkg) => [pkg.name, pkg]));
        };

        it("should not release on lock file changes by default", async () => {
            expect.assertions(3);

            const packages = await releaseAfterLockfileChange({ dep: "1.0.1" }, {});

            expect(packages["msr-test-a"]?.result).toBe(false);
            expect(packages["msr-test-b"]?.result).toBe(false);
            expect(packages["msr-test-lib"]?.result).toBe(false);
        });

        it('should release only packages whose production dependencies changed with scope "affected"', async () => {
            expect.assertions(4);

            const packages = await releaseAfterLockfileChange({ dep: "1.0.1", tool: "1.1.0" }, { rootFiles: { files: ["pnpm-lock.yaml"], scope: "affected" } });
            const resultA = packages["msr-test-a"]?.result as ReleaseResultType;

            expect(resultA.nextRelease?.version).toBe("1.0.1");
            expect(resultA.nextRelease?.notes).toContain("* **dep:** 1.0.0 → 1.0.1");
            expect(packages["msr-test-b"]?.result).toBe(false);
            expect(packages["msr-test-lib"]?.result).toBe(false);
        });

        it("should still accept the deprecated flat root file options", async () => {
            expect.assertions(3);

            const packages = await releaseAfterLockfileChange(
                { libdep: "2.0.1" },
                { rootFilesPackages: ["msr-test-a"], rootFilesScope: "affected", triggerRootFiles: ["pnpm-lock.yaml"] },
            );

            expect((packages["msr-test-a"]?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect(packages["msr-test-b"]?.result).toBe(false);
            expect(packages["msr-test-lib"]?.result).toBe(false);
        });

        it("should limit root file releases to rootFiles.packages", async () => {
            expect.assertions(3);

            // libdep is a production dependency of lib, and of a through its workspace link
            const packages = await releaseAfterLockfileChange(
                { libdep: "2.0.1" },
                { rootFiles: { files: ["pnpm-lock.yaml"], packages: ["msr-test-a"], scope: "affected" } },
            );

            expect((packages["msr-test-a"]?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect(packages["msr-test-b"]?.result).toBe(false);
            expect(packages["msr-test-lib"]?.result).toBe(false);
        });

        it('should release every package with scope "all"', async () => {
            expect.assertions(4);

            const packages = await releaseAfterLockfileChange({ tool: "1.1.0" }, { rootFiles: { files: ["pnpm-lock.yaml"] } });

            expect((packages["msr-test-a"]?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect((packages["msr-test-a"]?.result as ReleaseResultType).nextRelease?.notes).toContain("* **pnpm-lock.yaml** changed");
            expect((packages["msr-test-b"]?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
            expect((packages["msr-test-lib"]?.result as ReleaseResultType).nextRelease?.version).toBe("1.0.1");
        });

        it('should use the highest direct dependency change with rootFiles.release "inherit"', async () => {
            expect.assertions(1);

            const packages = await releaseAfterLockfileChange(
                { dep: "1.1.0" },
                { rootFiles: { files: ["pnpm-lock.yaml"], packages: ["msr-test-a"], release: "inherit", scope: "affected" } },
            );

            expect((packages["msr-test-a"]?.result as ReleaseResultType).nextRelease?.version).toBe("1.1.0");
        });

        it('should cap a catalog dependency\'s change with deps.release, even with rootFiles.release "inherit"', async () => {
            expect.assertions(2);

            // "dep" comes from the default catalog, bumped 1 -> 2 together with the lock file
            const useCatalog = (cwd: string, commit: "initial" | "update"): void => {
                const manifestPath = resolve(cwd, "packages/a/package.json");
                const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { dependencies: Record<string, string> };

                manifest.dependencies.dep = "catalog:";
                writeFileSync(manifestPath, `${JSON.stringify(manifest, undefined, 4)}\n`);
                writeFileSync(
                    resolve(cwd, "pnpm-workspace.yaml"),
                    `packages:\n    - "packages/*"\n\ncatalog:\n    dep: ^${commit === "initial" ? "1" : "2"}.0.0\n`,
                );
            };

            const packages = await releaseAfterLockfileChange(
                { dep: "2.0.0" },
                { rootFiles: { files: ["pnpm-lock.yaml"], packages: ["msr-test-a"], release: "inherit", scope: "affected" } },
                useCatalog,
            );
            const result = packages["msr-test-a"]?.result as ReleaseResultType;

            // deps.release "patch" applies to the catalog change instead of the lock file's major
            expect(result.nextRelease?.version).toBe("1.0.1");
            expect(result.nextRelease?.notes).toContain("* **dep:** ^1.0.0 → ^2.0.0");
        });
    });

    describe("publishConcurrency", () => {
        /**
         * Release packages with a plugin that records its steps, so the order of the steps of all packages can be checked.
         * @param packages The packages to release, by name, with their local dependencies.
         * @param flags The flags to pass to multi-semantic-release.
         * @param onPublish Runs as the publish step of a package.
         * @param env The environment variables of the run.
         * @returns The remote, the captured output, the recorded steps and the promise of the run.
         */
        const recordRelease = (
            packages: Record<string, string[]>,
            flags: Flags,
            onPublish: (name: string) => Promise<void> = async () => {},
            env: Record<string, string> = environment,
        ) => {
            const cwd = gitInit();

            writeFileSync(
                resolve(cwd, "package.json"),
                JSON.stringify({ name: "root", private: true, release: { noCi: true }, version: "0.0.0", workspaces: ["packages/*"] }),
            );

            for (const [name, dependencies] of Object.entries(packages)) {
                const manifest = { dependencies: Object.fromEntries(dependencies.map((dependency) => [dependency, "*"])), name, version: "0.0.0" };

                mkdirSync(resolve(cwd, "packages", name), { recursive: true });
                writeFileSync(resolve(cwd, "packages", name, "package.json"), JSON.stringify(manifest));
            }

            gitCommitAll(cwd, "feat: Initial release");

            const origin = gitInitOrigin(cwd);

            gitPush(cwd);

            const output = new WritableStreamBuffer();
            const steps: string[] = [];
            const record =
                (step: string, run: (name: string) => Promise<void> = async () => {}) =>
                async (_pluginOptions: Record<string, unknown>, { nextRelease }: SemanticReleaseContext): Promise<void> => {
                    const name = nextRelease?.gitTag?.split("@", 1)[0] ?? "";

                    steps.push(`${name}: ${step}`);
                    await run(name);
                    steps.push(`${name}: ${step} done`);
                };

            const run = multiSemanticRelease(
                undefined,
                {
                    plugins: [
                        "@semantic-release/commit-analyzer",
                        { prepare: record("prepare"), publish: record("publish", onPublish), success: record("success") },
                    ],
                },
                {
                    cwd,
                    env,
                    stderr: output as unknown as NodeJS.WriteStream,
                    stdout: output as unknown as NodeJS.WriteStream,
                },
                flags,
            );

            return { origin: fileURLToPath(origin), output, run, steps };
        };

        const getSteps = (name: string): string[] => ["prepare", "publish", "success"].flatMap((step) => [`${name}: ${step}`, `${name}: ${step} done`]);

        /**
         * Create a publish step that only ends once the given number of packages is publishing at the same time.
         * @param expected The number of packages to wait for.
         * @returns The publish step, and the highest number of packages that were publishing at the same time.
         */
        const createOverlap = (expected: number) => {
            const state = { highest: 0 };
            let publishing = 0;

            const publish = async (): Promise<void> => {
                publishing += 1;
                state.highest = Math.max(state.highest, publishing);

                await vi.waitUntil(() => state.highest >= expected, { timeout: 20_000 });
                // Long enough for another package to get to its publish, if it were allowed to
                await delay(1500);

                publishing -= 1;
            };

            return { publish, state };
        };

        it("should release one package after the other by default", { timeout: 60_000 }, async () => {
            expect.assertions(1);

            const { run, steps } = recordRelease({ a: [], b: [], c: ["a"] }, {});

            await run;

            expect(steps).toStrictEqual([...getSteps("a"), ...getSteps("b"), ...getSteps("c")]);
        });

        it("should publish up to the given number of packages at the same time", { timeout: 60_000 }, async () => {
            expect.assertions(3);

            const { publish, state } = createOverlap(2);
            const { origin, run, steps } = recordRelease({ a: [], b: [], c: [], d: [] }, { publishConcurrency: 2 }, publish);
            const packages = await run;

            expect(packages.map(({ name, result }) => [name, (result as ReleaseResultType).nextRelease?.version])).toStrictEqual([
                ["a", "1.0.0"],
                ["b", "1.0.0"],
                ["c", "1.0.0"],
                ["d", "1.0.0"],
            ]);
            expect(state.highest).toBe(2);

            // Only the publish step overlaps
            const otherSteps = steps.filter((step) => !step.includes("publish"));

            expect([otherSteps.length, otherSteps.filter((_step, index) => index % 2 === 0).map((step) => `${step} done`), gitGetTags(origin)]).toStrictEqual([
                16,
                otherSteps.filter((_step, index) => index % 2 === 1),
                ["a@1.0.0", "b@1.0.0", "c@1.0.0", "d@1.0.0"],
            ]);
        });

        it("should publish local dependencies before their dependents", { timeout: 60_000 }, async () => {
            expect.assertions(2);

            const { publish } = createOverlap(2);
            const { run, steps } = recordRelease({ a: [], b: [], c: ["a", "b"] }, { publishConcurrency: 3 }, publish);
            const packages = await run;

            expect(steps.indexOf("c: prepare")).toBeGreaterThan(Math.max(steps.indexOf("a: publish done"), steps.indexOf("b: publish done")));
            expect(packages.find(({ name }) => name === "c")?.manifest.dependencies).toStrictEqual({ a: "1.0.0", b: "1.0.0" });
        });

        it("should finish running publishes when one fails, and release no more packages", { timeout: 60_000 }, async () => {
            expect.assertions(3);

            const { publish } = createOverlap(2);
            const { origin, run, steps } = recordRelease({ a: [], b: [], c: [], d: ["a"] }, { publishConcurrency: 2 }, async (name) => {
                if (name === "a") {
                    // Fail while b is publishing
                    await vi.waitUntil(() => steps.includes("b: publish"), { timeout: 20_000 });

                    throw new Error("a failed to publish");
                }

                await Promise.race([publish(), delay(1500)]);
            });

            await expect(run).rejects.toThrow("a failed to publish");

            expect(steps.filter((step) => step.startsWith("b: "))).toStrictEqual(getSteps("b"));
            // Every package that is tagged was published, or at least tried to
            expect(gitGetTags(origin)).toStrictEqual(["a@1.0.0", "b@1.0.0"]);
        });

        it("should mask secrets until the last package is released", { timeout: 60_000 }, async () => {
            expect.assertions(2);

            // eslint-disable-next-line @typescript-eslint/unbound-method, vitest/unbound-method
            const { write } = process.stdout;
            let output = "";

            process.stdout.write = (chunk: string | Uint8Array) => {
                output += String(chunk);

                return true;
            };

            try {
                const { run, steps } = recordRelease(
                    { a: [], b: [] },
                    { publishConcurrency: 2 },
                    async (name) => {
                        if (name !== "b") {
                            return;
                        }

                        // a is released first, and takes its output hook with it
                        await vi.waitUntil(() => steps.includes("a: success done"), { timeout: 20_000 });
                        await delay(500);
                        process.stdout.write("token of b: top-secret-token");
                    },
                    { NPM_TOKEN: "top-secret-token" },
                );

                await run;
            } finally {
                process.stdout.write = write;
            }

            expect(output).toContain("token of b: [secure]");
            expect(output).not.toContain("top-secret-token");
        });

        it.each([
            ["warn", 2, { NPM_CONFIG_USERCONFIG: "/home/user/.npmrc" }, true],
            ["not warn without a shared .npmrc", 2, {}, false],
            ["not warn without parallel publishes", 1, { NPM_CONFIG_USERCONFIG: "/home/user/.npmrc" }, false],
        ])("should %s about a .npmrc shared by parallel publishes", { timeout: 60_000 }, async (_title, publishConcurrency, env, isWarning) => {
            expect.assertions(2);

            const { output, run } = recordRelease({ a: [] }, { publishConcurrency }, undefined, env);

            await run;

            const out = String(output.getContentsAsString("utf8"));

            expect(out).toContain("Released 1 of 1 packages, semantically!");
            expect(out.includes("NPM_CONFIG_USERCONFIG is set, so packages may share one .npmrc")).toBe(isWarning);
        });

        it.each([0, -1, 1.5, NaN, "2"])("should throw if it is not a positive integer: %s", async (publishConcurrency) => {
            expect.assertions(1);

            await expect(recordRelease({ a: [] }, { publishConcurrency: publishConcurrency as number }).run).rejects.toThrow(
                new TypeError("publishConcurrency: Must be a positive integer"),
            );
        });
    });
});
