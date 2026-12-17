import { setImmediate } from "node:timers/promises";

import { describe, expect, it } from "vitest";

import releasePackages from "../src/release-packages";
import type { Package } from "../src/types";

const createPackage = (name: string, localDependencies: Package[] = []): Package => {
    return { deps: [], dir: "", localDeps: localDependencies, manifest: { name, version: "0.0.0" }, name, options: {}, path: "", plugins: {} };
};

/**
 * Start releasing packages whose steps are recorded and whose publishes end when the test says so.
 * @param packages The packages to release.
 * @param publishConcurrency The number of packages that can publish at the same time.
 * @returns The recorded steps, the promise of the run, and functions that end the publish of a package.
 */
const startRun = (packages: Package[], publishConcurrency: number) => {
    const steps: string[] = [];
    const publishes = new Map<string, { reject: (error: Error) => void; resolve: () => void }>();

    const run = releasePackages(packages, publishConcurrency, async ({ name }, runPublish) => {
        steps.push(`${name}: prepare`);
        // Give other packages the chance to run in between
        await setImmediate();
        steps.push(`${name}: prepared`);

        try {
            await runPublish(async () => {
                steps.push(`${name}: publish`);

                await new Promise<void>((resolve, reject) => {
                    publishes.set(name, { reject, resolve });
                });

                steps.push(`${name}: published`);
            });
        } catch (error) {
            steps.push(`${name}: fail`);
            await setImmediate();
            steps.push(`${name}: failed`);

            throw error;
        }

        steps.push(`${name}: success`);
        await setImmediate();
        steps.push(`${name}: done`);
    });
    // The tests assert on the run later; don't report it as unhandled until then
    const settled = (async (): Promise<unknown> => {
        try {
            await run;

            return undefined;
        } catch (error) {
            return error;
        }
    })();

    /** Wait until nothing moves on without a publish ending. */
    const settle = async (): Promise<void> => {
        for (let index = 0; index < 20; index += 1) {
            // eslint-disable-next-line no-await-in-loop
            await setImmediate();
        }
    };

    return {
        failPublish: async (name: string): Promise<void> => {
            publishes.get(name)?.reject(new Error(`${name} failed`));
            await settle();
        },
        finishPublish: async (name: string): Promise<void> => {
            publishes.get(name)?.resolve();
            await settle();
        },
        settle,
        settled,
        steps,
    };
};

const getRelease = (name: string): string[] => ["prepare", "prepared", "publish", "published", "success", "done"].map((step) => `${name}: ${step}`);

describe("releasePackages()", () => {
    it("should release one package after the other with a concurrency of 1", async () => {
        expect.assertions(3);

        const { finishPublish, settle, settled, steps } = startRun([createPackage("a"), createPackage("b")], 1);

        await settle();

        expect(steps).toStrictEqual(["a: prepare", "a: prepared", "a: publish"]);

        await finishPublish("a");
        await finishPublish("b");

        await expect(settled).resolves.toBeUndefined();

        expect(steps).toStrictEqual([...getRelease("a"), ...getRelease("b")]);
    });

    it("should publish as many packages at the same time as allowed, and no more", async () => {
        expect.assertions(4);

        const { finishPublish, settle, settled, steps } = startRun(
            ["a", "b", "c", "d"].map((name) => createPackage(name)),
            2,
        );

        await settle();

        expect(steps).toStrictEqual(["a: prepare", "a: prepared", "a: publish", "b: prepare", "b: prepared", "b: publish"]);

        await finishPublish("b");

        // a is still publishing
        expect(steps.slice(6)).toStrictEqual(["b: published", "b: success", "b: done", "c: prepare", "c: prepared", "c: publish"]);

        await finishPublish("a");
        await finishPublish("c");
        await finishPublish("d");

        await expect(settled).resolves.toBeUndefined();

        expect(steps).toHaveLength(24);
    });

    it("should not run the steps after the publish next to the steps before the publish of another package", async () => {
        expect.assertions(2);

        const steps: string[] = [];
        const track = async (step: string): Promise<void> => {
            steps.push(`${step} start`);
            await setImmediate();
            await setImmediate();
            steps.push(`${step} end`);
        };

        // The publish of a ends while b is prepared
        await releasePackages([createPackage("a"), createPackage("b")], 2, async ({ name }, runPublish) => {
            await track(`prepare ${name}`);
            await runPublish(async () => {
                await setImmediate();
            });
            await track(`success ${name}`);
        });

        const starts = steps.filter((_step, index) => index % 2 === 0);

        expect(starts).toStrictEqual(["prepare a start", "prepare b start", "success a start", "success b start"]);
        expect(steps).toStrictEqual(starts.flatMap((step) => [step, step.replace("start", "end")]));
    });

    it("should not start a package before its local dependencies are released", async () => {
        expect.assertions(4);

        const a = createPackage("a");
        const b = createPackage("b");
        const { finishPublish, settle, settled, steps } = startRun([a, b, createPackage("c", [a, b])], 3);

        await settle();

        expect(steps).not.toContain("c: prepare");

        await finishPublish("b");

        // a is still publishing
        expect(steps).not.toContain("c: prepare");

        await finishPublish("a");

        expect(steps.slice(steps.indexOf("a: done"))).toStrictEqual(["a: done", "c: prepare", "c: prepared", "c: publish"]);

        await finishPublish("c");

        await expect(settled).resolves.toBeUndefined();
    });

    it("should finish the running publishes when one fails, and start no more packages", async () => {
        expect.assertions(3);

        const { failPublish, finishPublish, settle, settled, steps } = startRun(
            ["a", "b", "c", "d"].map((name) => createPackage(name)),
            2,
        );
        let isSettled = false;

        const waiting = (async () => {
            const error = await settled;

            isSettled = true;

            return error;
        })();

        await settle();
        await failPublish("a");

        // b is still publishing
        expect(isSettled).toBe(false);

        await finishPublish("b");

        await expect(waiting).resolves.toStrictEqual(new Error("a failed"));

        expect(steps.slice(6)).toStrictEqual(["a: fail", "a: failed", "b: published", "b: success", "b: done"]);
    });

    it("should finish a package that is prepared when a publish fails, and start no more packages", async () => {
        expect.assertions(2);

        const steps: string[] = [];

        // The publish of a fails while b is prepared, c waits for b to publish
        const run = releasePackages(
            ["a", "b", "c"].map((name) => createPackage(name)),
            3,
            async ({ name }, runPublish) => {
                steps.push(`${name}: prepare`);
                await setImmediate();
                await setImmediate();
                await runPublish(async () => {
                    await setImmediate();

                    if (name === "a") {
                        throw new Error("a failed");
                    }

                    steps.push(`${name}: published`);
                });
            },
        );

        await expect(run).rejects.toThrow("a failed");

        expect(steps).toStrictEqual(["a: prepare", "b: prepare", "b: published"]);
    });

    it("should report every error when several publishes fail", async () => {
        expect.assertions(2);

        const { failPublish, settle, settled } = startRun(
            ["a", "b"].map((name) => createPackage(name)),
            2,
        );

        await settle();
        await failPublish("b");
        await failPublish("a");

        const error = (await settled) as AggregateError;

        expect(error.message).toBe("2 packages failed to release");
        expect(error.errors).toStrictEqual([new Error("b failed"), new Error("a failed")]);
    });

    it("should start no more packages when a package fails before its publish", async () => {
        expect.assertions(2);

        const started: string[] = [];

        await expect(
            releasePackages(
                ["a", "b"].map((name) => createPackage(name)),
                2,
                async ({ name }) => {
                    started.push(name);
                    await setImmediate();

                    throw new Error(`${name} failed`);
                },
            ),
        ).rejects.toThrow("a failed");

        expect(started).toStrictEqual(["a"]);
    });
});
