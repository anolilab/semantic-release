import { describe, expect, it } from "vitest";

import getConfigSemantic from "../src/get-config-semantic";
import { gitInit } from "./helpers/git";

describe("getConfigSemantic()", () => {
    it("should default to semantic-release's plugins when none are configured", async () => {
        expect.assertions(1);

        const cwd = gitInit();

        const { options } = await getConfigSemantic({ cwd, env: {}, stderr: process.stderr, stdout: process.stdout }, {});

        expect(options.plugins).toStrictEqual([
            "@semantic-release/commit-analyzer",
            "@semantic-release/release-notes-generator",
            "@semantic-release/npm",
            "@semantic-release/github",
        ]);
    });
});
