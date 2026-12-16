import { describe, expect, it } from "vitest";

import type { Package } from "../src/types";
import { resolveReleaseType } from "../src/update-dependencies";

describe("resolveReleaseType()", () => {
    it("works correctly with no deps", () => {
        expect.assertions(1);

        expect(resolveReleaseType({ localDeps: [], manifest: {} } as unknown as Package)).toBeUndefined();
    });

    it("works correctly with deps", () => {
        expect.assertions(6);

        const package1 = { _nextType: "patch", localDeps: [], manifest: {} } as unknown as Package;

        expect(resolveReleaseType(package1)).toBe("patch");

        const package2 = { _nextType: undefined, localDeps: [], manifest: {} } as unknown as Package;

        expect(resolveReleaseType(package2)).toBeUndefined();

        const package3 = {
            _nextType: undefined,
            localDeps: [
                { _nextType: false, localDeps: [], manifest: {} },
                { _nextType: false, localDeps: [], manifest: {} },
            ],
            manifest: {},
        } as unknown as Package;

        expect(resolveReleaseType(package3)).toBeUndefined();

        const package4 = {
            _nextType: undefined,
            localDeps: [
                { _lastRelease: { version: "1.0.0" }, _nextType: "patch", localDeps: [], manifest: {}, name: "a" },
                { _lastRelease: { version: "1.0.0" }, _nextType: false, localDeps: [], manifest: {}, name: "b" },
            ],
            manifest: { dependencies: { a: "1.0.0" } },
        } as unknown as Package;

        expect(resolveReleaseType(package4)).toBe("patch");

        const package5 = {
            _nextType: undefined,
            localDeps: [
                {
                    _nextType: false,
                    localDeps: [
                        { _nextType: false, localDeps: [], manifest: {} },
                        { _nextType: false, localDeps: [], manifest: {} },
                    ],
                    manifest: {},
                },
            ],
            manifest: {},
        } as unknown as Package;

        expect(resolveReleaseType(package5)).toBeUndefined();

        const package6 = {
            _nextType: undefined,
            localDeps: [
                {
                    _lastRelease: { version: "1.0.0" },
                    _nextType: false,
                    localDeps: [
                        { _lastRelease: { version: "1.0.0" }, _nextType: false, localDeps: [], manifest: {}, name: "b" },
                        { _lastRelease: { version: "1.0.0" }, _nextType: "patch", localDeps: [], manifest: {}, name: "c" },
                        { _lastRelease: { version: "1.0.0" }, _nextType: "major", localDeps: [], manifest: {}, name: "d" },
                    ],
                    manifest: { dependencies: { b: "1.0.0", c: "1.0.0", d: "1.0.0" } },
                    name: "a",
                },
            ],
            manifest: { dependencies: { a: "1.0.0" } },
        } as unknown as Package;

        expect(resolveReleaseType(package6, "override", "inherit")).toBe("patch");
    });

    it("no infinite loops", () => {
        expect.assertions(4);

        const package1 = { _nextType: "patch", localDeps: [] as unknown[], manifest: {} } as unknown as Package;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        (package1 as any).localDeps.push(package1);

        expect(resolveReleaseType(package1)).toBe("patch");

        const package2 = { _nextType: undefined, localDeps: [] as unknown[], manifest: {} } as unknown as Package;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        (package2 as any).localDeps.push(package2);

        expect(resolveReleaseType(package2)).toBeUndefined();

        const package3 = {
            _nextType: undefined,
            localDeps: [
                { _nextType: false, localDeps: [] as unknown[], manifest: {} },
                { _nextType: false, localDeps: [] as unknown[], manifest: {} },
            ],
            manifest: {},
        } as unknown as Package;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        (package3 as any).localDeps[0].localDeps.push((package3 as any).localDeps[0]);

        expect(resolveReleaseType(package3)).toBeUndefined();

        const package4 = {
            _nextType: undefined,
            localDeps: [
                { _lastRelease: { version: "1.0.0" }, _nextType: "patch", localDeps: [] as unknown[], manifest: {}, name: "a" },
                { _lastRelease: { version: "1.0.0" }, _nextType: "major", localDeps: [] as unknown[], manifest: {}, name: "b" },
            ],
            manifest: { dependencies: { a: "1.0.0", b: "1.0.0" } },
        } as unknown as Package;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
        (package4 as any).localDeps[0].localDeps.push((package4 as any).localDeps[0]);

        expect(resolveReleaseType(package4)).toBe("patch");
    });

    describe("analyzed dependencies", () => {
        const createPackage = (name: string, localDependencies: Package[]): Package =>
            ({
                _lastRelease: { version: "1.0.0" },
                localDeps: localDependencies,
                manifest: { dependencies: Object.fromEntries(localDependencies.map((dependency) => [dependency.name, "1.0.0"])), name },
                name,
            }) as unknown as Package;

        // What the analyzeCommits step does for each package, in dependency order.
        const analyze = (package_: Package, commitType?: "major" | "minor" | "patch"): string | undefined => {
            /* eslint-disable no-param-reassign */
            package_._nextType = commitType;
            package_._analyzed = true;
            package_._nextType = resolveReleaseType(package_) as Package["_nextType"];
            /* eslint-enable no-param-reassign */

            return package_._nextType ?? undefined;
        };

        it("does not walk the dependencies of an analyzed package again", () => {
            expect.assertions(2);

            const packages: Package[] = [];
            let reads = 0;

            // Every package depends on all packages before it, so the number of paths doubles with each one.
            for (let index = 0; index < 8; index += 1) {
                const localDependencies = [...packages];
                const package_ = createPackage(`package-${String(index)}`, localDependencies);

                Object.defineProperty(package_, "localDeps", {
                    get: () => {
                        reads += 1;

                        return localDependencies;
                    },
                });

                packages.push(package_);
            }

            expect(packages.map((package_) => analyze(package_))).toStrictEqual(packages.map(() => undefined));
            // A few reads per package, not one per path.
            expect(reads).toBeLessThan(packages.length * 10);
        });

        it("cascades a release through analyzed packages", () => {
            expect.assertions(5);

            const a = createPackage("a", []);
            const b = createPackage("b", [a]);
            const c = createPackage("c", [b]);
            const unrelated = createPackage("unrelated", []);

            expect(analyze(a, "minor")).toBe("minor");
            expect(analyze(b)).toBe("patch");
            expect(analyze(c)).toBe("patch");
            expect(analyze(unrelated)).toBeUndefined();
            expect([b.manifest.dependencies, c.manifest.dependencies]).toStrictEqual([{ a: "1.1.0" }, { b: "1.0.1" }]);
        });

        it("still resolves a dependency that has not been analyzed yet", () => {
            expect.assertions(1);

            const a = createPackage("a", []);
            const b = createPackage("b", [a]);
            const c = createPackage("c", [b]);

            a._nextType = "minor";

            expect(analyze(c)).toBe("patch");
        });

        it("does not depend on a release an analyzed package of a cycle did not get", () => {
            expect.assertions(4);

            const a = createPackage("a", []);
            const b = createPackage("b", [a]);
            const c = createPackage("c", [a]);

            a.localDeps.push(b);
            (a.manifest.dependencies as Record<string, string>).b = "1.0.0";

            // `a` is analyzed before the commits of `b` are known and is not released in this run.
            expect(analyze(a)).toBeUndefined();
            expect(analyze(b, "minor")).toBe("minor");
            expect(analyze(c)).toBeUndefined();
            expect(c.manifest.dependencies).toStrictEqual({ a: "1.0.0" });
        });
    });
});
