import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// eslint-disable-next-line e18e/ban-dependencies
import type { Result } from "execa";
// eslint-disable-next-line e18e/ban-dependencies
import { execa } from "execa";
import { describe, expect, it } from "vitest";

import { copyDirectory } from "../helpers/file";
import { gitCommitAll, gitInit, gitInitOrigin, gitPush } from "../helpers/git";

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixturesPath = resolve(__dirname, "../../__fixtures__");
const msrBin = resolve(__dirname, "../../dist/bin/cli.js");
const environment: Record<string, string | undefined> = {
    PATH: process.env.PATH,
};

describe("multi-semantic-release CLI", () => {
    it("initial commit (changes in all packages)", { timeout: 60_000 }, async () => {
        expect.assertions(3);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        const result: Result = await execa("node", [msrBin, "--no-sequential-prepare"], { cwd, env: environment, extendEnv: false });
        const { exitCode, stderr, stdout } = result;

        expect(stdout).toMatch("Started multirelease! Loading 4 packages...");

        expect(stderr).toBe("");

        expect(exitCode).toBe(0);
    });

    it("initial commit (changes in 2 packages, 2 filtered out)", { timeout: 60_000 }, async () => {
        expect.assertions(2);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        // Run via command line.
        const out: Result = await execa("node", [msrBin, "--ignore-packages=packages/c/**,packages/d/**"], {
            cwd,
            env: environment,
            extendEnv: false,
        });

        expect(out.stdout).toMatch("Started multirelease! Loading 2 packages...");
        expect(out.stdout).toMatch("Released 2 of 2 packages");
    });

    it("publish concurrency", { timeout: 60_000 }, async () => {
        expect.assertions(2);

        // Create Git repo with copy of Yarn workspaces fixture.
        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        await expect(execa("node", [msrBin, "--publish-concurrency=0"], { cwd, env: environment, extendEnv: false })).rejects.toThrow(
            "publishConcurrency: Must be a positive integer",
        );

        const { stdout } = await execa("node", [msrBin, "--publish-concurrency=2"], { cwd, env: environment, extendEnv: false });

        expect(stdout).toMatch("Released 4 of 4 packages, semantically!");
    });

    it.each([
        ["--root-files.files=pnpm-lock.yaml,.npmrc", "--root-files.packages=msr-test-a,msr-test-b"],
        ["--trigger-root-files=pnpm-lock.yaml,.npmrc", "--root-files-packages=msr-test-a,msr-test-b"],
    ])("root file change (comma-separated lists: %s %s)", { timeout: 60_000 }, async (filesFlag, packagesFlag) => {
        expect.assertions(3);

        const cwd = gitInit();

        copyDirectory(`${fixturesPath}/yarnWorkspaces/`, cwd);

        gitCommitAll(cwd, "feat: Initial release");
        gitInitOrigin(cwd);
        gitPush(cwd);

        await execa("node", [msrBin], { cwd, env: environment, extendEnv: false });

        writeFileSync(resolve(cwd, ".npmrc"), "save-exact=true\n");
        gitCommitAll(cwd, "chore: add .npmrc");
        gitPush(cwd);

        // yargs doesn't split dotted options itself, and the flat ones are deprecated aliases: both lists must still be split on commas
        const { stdout } = await execa("node", [msrBin, filesFlag, packagesFlag], {
            cwd,
            env: environment,
            extendEnv: false,
        });

        expect(stdout).toMatch("Created tag msr-test-a@1.0.1");
        expect(stdout).toMatch("Created tag msr-test-b@1.0.1");
        expect(stdout).not.toMatch("Created tag msr-test-c@");
    });
});
