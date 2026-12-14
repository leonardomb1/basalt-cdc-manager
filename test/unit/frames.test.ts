import { expect, test } from "bun:test";
import { readFrames } from "../../src/basalt/frames";

const text = `{"type":"data","len":12}\n{"a":"\u00e9"}\n\n{"type":"load","rows":1}\n{"type":"data","len":3}\nx\ny{"type":"status","ok":true}\n`;

test.each([1, 2, 7, 1_000])("skips result bytes, in chunks of %d", async (size) => {
  const bytes = new TextEncoder().encode(text);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
  expect(await Array.fromAsync(readFrames(stream))).toEqual([{ type: "load", rows: 1 }, { type: "status", ok: true }]);
});
