import { expect, test } from "bun:test";
import { Slots } from "../../src/feeds/slots";

test("never runs more at once than there are slots", async () => {
  const slots = new Slots(2);
  let running = 0;
  let most = 0;
  const work = async () => {
    using _slot = await slots.take();
    most = Math.max(most, ++running);
    await Bun.sleep(2);
    running--;
  };
  for (let round = 0; round < 3; round++) await Promise.all(Array.from({ length: 10 }, work));
  expect(most).toBe(2);
});
