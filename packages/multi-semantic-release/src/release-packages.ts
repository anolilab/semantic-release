import type { Package, RunPublish } from "./types";

/**
 * Create a lock that is held by one caller at a time and passed on in the order it was asked for.
 * @returns A function that resolves once the lock is free, with the function that unlocks it again.
 */
const createLock = (): (() => Promise<() => void>) => {
    let lastUnlocked: Promise<void> = Promise.resolve();

    return async () => {
        const previousUnlocked = lastUnlocked;
        let unlock: () => void = () => {};

        // eslint-disable-next-line unicorn/prefer-promise-with-resolvers -- not part of the configured TypeScript lib
        lastUnlocked = new Promise((resolve) => {
            unlock = resolve;
        });

        await previousUnlocked;

        return unlock;
    };
};

/**
 * Release packages in the given order, with up to `publishConcurrency` of them publishing at the same time.
 *
 * Only the publish step overlaps. Everything else a release does (analyzing, committing, tagging, pushing and the
 * success and fail steps) runs for one package at a time, as these steps share the Git repository and the workspace.
 *
 * A package is only started once its local dependencies are released and it can publish right away. A failed publish
 * therefore never leaves packages behind that are tagged but still waiting to be published.
 * @param packages The packages to release, each after its local dependencies.
 * @param publishConcurrency The number of packages that can publish at the same time.
 * @param release Releases a package and runs its publish step through the passed function.
 * @returns Promise that resolves when all packages are released.
 * @throws The error of the failed release, or an AggregateError if several failed. Releases that already started are
 * finished first, and no others are started.
 * @internal
 */
const releasePackages = async (
    packages: Package[],
    publishConcurrency: number,
    release: (package_: Package, runPublish: RunPublish) => Promise<void>,
): Promise<void> => {
    const lock = createLock();
    const running = new Map<Package, Promise<void>>();
    const errors: unknown[] = [];
    // Set as soon as a publish fails; its error follows once semantic-release has run the fail step
    const state = { hasFailed: false };

    const start = async (package_: Package, unlockStart: () => void): Promise<void> => {
        let unlock = unlockStart;

        try {
            await release(package_, async (publish) => {
                unlock();

                try {
                    return await publish();
                } catch (error) {
                    state.hasFailed = true;

                    throw error;
                } finally {
                    unlock = await lock();
                }
            });
        } catch (error) {
            state.hasFailed = true;
            errors.push(error);
        } finally {
            running.delete(package_);
            unlock();
        }
    };

    for (const nextPackage of packages) {
        while (running.size >= publishConcurrency || nextPackage.localDeps.some((dependency) => running.has(dependency))) {
            // eslint-disable-next-line no-await-in-loop
            await Promise.race(running.values());
        }

        // eslint-disable-next-line no-await-in-loop
        const unlock = await lock();

        if (state.hasFailed) {
            unlock();

            break;
        }

        running.set(nextPackage, start(nextPackage, unlock));
    }

    await Promise.all(running.values());

    if (errors.length > 0) {
        throw errors.length === 1 ? errors[0] : new AggregateError(errors, `${String(errors.length)} packages failed to release`);
    }
};

export default releasePackages;
