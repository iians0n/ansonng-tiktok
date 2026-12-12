import test from "node:test";
import assert from "node:assert/strict";
import { buildCraftRequest } from "./craft-request.js";

test("craft request trims the name and preserves chosen catalog ids", () => {
  assert.deepEqual(
    buildCraftRequest({ name: "  North Star ", kind: "compass", materialId: "moonstone" }),
    {
      name: "North Star",
      kind: "compass",
      materialId: "moonstone",
    },
  );
});
