/**
 * Keep the first hook that is installed on the `write` method of the given streams until it is released.
 *
 * semantic-release hooks `process.stdout` and `process.stderr` to mask secrets, and puts back the `write` method it
 * found when it is done. With overlapping runs, the first one to finish would remove the hook the others still rely
 * on, and the last one would put back a hook that is no longer needed. All runs mask the same secrets, so the first
 * hook is enough for all of them.
 * @param streams The streams semantic-release hooks.
 * @returns A function that restores the original `write` methods.
 * @internal
 */
const keepOutputHooked = (streams: NodeJS.WriteStream[]): (() => void) => {
    const restores = streams.map((stream) => {
        const descriptor = Object.getOwnPropertyDescriptor(stream, "write");
        // eslint-disable-next-line @typescript-eslint/unbound-method
        const { write: originalWrite } = stream;
        let currentWrite = originalWrite;

        Object.defineProperty(stream, "write", {
            configurable: true,
            enumerable: true,
            get: () => currentWrite,
            set: (write: typeof originalWrite) => {
                if (currentWrite === originalWrite) {
                    currentWrite = write;
                }
            },
        });

        return () => {
            if (descriptor) {
                Object.defineProperty(stream, "write", descriptor);
            } else {
                Reflect.deleteProperty(stream, "write");
            }
        };
    });

    return () => {
        for (const restore of restores) {
            restore();
        }
    };
};

export default keepOutputHooked;
