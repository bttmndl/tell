import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plan } from "./drive.ts";

describe("plan", () => {
  it("opens the calculator and presses 25 ÷ 31 + 23", () => {
    const steps = plan("open calculator and do 25 divided by 31 plus 23");
    assert.deepEqual(
      steps.map((step) => (step.op === "key" ? step.key : step.op === "open" ? `open:${step.app}` : step.op)),
      ["open:calculator", "2", "5", "÷", "3", "1", "+", "2", "3", "="],
    );
  });

  it("continues a sum as its own sentence", () => {
    const steps = plan("Now do 25 divided by 31. Plus 23.");
    assert.equal(steps.filter((step) => step.op === "key" && step.key === "+").length, 1);
    assert.equal(steps.at(-1) && steps.at(-1)?.op === "key" && steps.at(-1)?.op === "key" ? (steps.at(-1) as { key: string }).key : "", "=");
  });

  it("toggles a setting and edits a cell", () => {
    assert.equal(plan("open settings and turn on airplane mode")[1]?.op, "toggle");
    const cell = plan("put B2 to 120");
    assert.equal(cell[0]?.op, "open");
    assert.deepEqual(cell[1], { op: "cell", cell: "B2", value: "120" });
  });
});
