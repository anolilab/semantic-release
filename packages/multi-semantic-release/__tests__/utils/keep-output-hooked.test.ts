/* eslint-disable @typescript-eslint/unbound-method, vitest/unbound-method */
import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import keepOutputHooked from "../../src/utils/keep-output-hooked";

const createStream = () => {
    const output: string[] = [];
    const stream = new Writable({
        decodeStrings: false,
        write: (chunk: string, _encoding, callback) => {
            output.push(chunk);
            callback();
        },
    }) as unknown as NodeJS.WriteStream;

    return { output, stream };
};

/**
 * Mask "secret" in the output of a stream, the way semantic-release does it with `hook-std`.
 * @param stream The stream to hook.
 * @returns A function that puts back the `write` method the hook found.
 */
const maskOutput = (stream: NodeJS.WriteStream): (() => void) => {
    const { write } = stream;

    // eslint-disable-next-line no-param-reassign
    stream.write = (chunk: string) => write.call(stream, chunk.replace("secret", "[secure]"));

    return () => {
        // eslint-disable-next-line no-param-reassign
        stream.write = write;
    };
};

describe("keepOutputHooked()", () => {
    it("should keep masking the output until the last overlapping run is done", () => {
        expect.assertions(1);

        const { output, stream } = createStream();
        const restore = keepOutputHooked([stream]);
        const unmaskA = maskOutput(stream);
        const unmaskB = maskOutput(stream);

        unmaskA();
        stream.write("b: secret");

        const unmaskC = maskOutput(stream);

        unmaskB();
        stream.write("c: secret");
        unmaskC();
        restore();

        expect(output).toStrictEqual(["b: [secure]", "c: [secure]"]);
    });

    it("should restore the original write method", () => {
        expect.assertions(3);

        const { output, stream } = createStream();
        const { write } = stream;
        const restore = keepOutputHooked([stream]);

        maskOutput(stream);
        restore();
        stream.write("secret");

        expect(stream.write).toBe(write);
        expect(Object.hasOwn(stream, "write")).toBe(false);
        expect(output).toStrictEqual(["secret"]);
    });

    it("should restore a write method that was replaced before", () => {
        expect.assertions(1);

        const { stream } = createStream();
        const replacedWrite = (() => true) as typeof stream.write;

        stream.write = replacedWrite;

        const restore = keepOutputHooked([stream]);

        maskOutput(stream);
        restore();

        expect(Object.getOwnPropertyDescriptor(stream, "write")).toMatchObject({ value: replacedWrite, writable: true });
    });
});
