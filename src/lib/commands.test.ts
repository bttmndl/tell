import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateMath, interpret, launchFor, resolveContact, SAMPLE_CONTACTS } from "./commands.ts";

describe("interpret", () => {
  it("opens gmail from a polite phrase", () => {
    assert.deepEqual(interpret("please open Gmail"), { kind: "open", app: "gmail" });
    assert.deepEqual(interpret("let's open gmail"), { kind: "open", app: "gmail" });
  });

  it("builds an email and keeps send out of the body", () => {
    assert.deepEqual(
      interpret(
        "open Gmail and type a mail to Sam about the launch saying we are on track and send it",
      ),
      {
        kind: "email",
        to: "sam",
        subject: "The launch",
        body: "We are on track",
        send: true,
      },
    );
  });

  it("composes without sending until asked", () => {
    const intent = interpret("compose an email to Mom about dinner saying I'll be late");
    assert.equal(intent.kind, "email");
    if (intent.kind !== "email") return;
    assert.equal(intent.to, "mom");
    assert.equal(intent.subject, "Dinner");
    assert.match(intent.body, /late/);
    assert.equal(intent.send, false);
  });

  it("treats send it as its own step", () => {
    assert.equal(interpret("send it").kind, "send");
  });

  it("continues a draft", () => {
    const intent = interpret("saying I'll be there at 7", {
      kind: "email",
      to: "sam",
      subject: "dinner",
      body: "",
    });
    assert.deepEqual(intent, {
      kind: "email",
      to: "sam",
      subject: "dinner",
      body: "I'll be there at 7",
      send: false,
    });
  });

  it("parses calls, texts, timers, maps, and playback", () => {
    assert.equal(interpret("call Mom").kind, "call");
    const text = interpret("text Alex saying running five minutes late");
    assert.equal(text.kind, "sms");
    if (text.kind === "sms") assert.equal(text.to, "alex");
    const timer = interpret("set a timer for five minutes");
    assert.equal(timer.kind, "timer");
    if (timer.kind === "timer") assert.equal(timer.seconds, 300);
    assert.equal(interpret("directions to the airport").kind, "navigate");
    const play = interpret("play lo-fi hip hop on youtube");
    assert.equal(play.kind, "play");
    if (play.kind === "play") assert.equal(play.service, "youtube");
  });

  it("does the calculator and the weather inside the command", () => {
    const math = interpret("what's 18% of 64");
    assert.equal(math.kind, "calculate");
    if (math.kind === "calculate") assert.equal(math.result, 11.52);
    assert.equal(evaluateMath("12 times 4")?.result, 48);
    const weather = interpret("weather in Tokyo");
    assert.deepEqual(weather, { kind: "weather", place: "tokyo" });
    assert.equal(interpret("open the calculator").kind, "calculate");
    assert.equal(interpret("open maps").kind, "navigate");
  });

  it("refuses system settings instead of pretending", () => {
    assert.equal(interpret("turn up the volume").kind, "unsupported");
    assert.equal(interpret("open settings").kind, "unsupported");
  });
});

describe("contacts and launch", () => {
  it("resolves a first name", () => {
    assert.equal(resolveContact("sam", SAMPLE_CONTACTS)?.email, "sam@example.com");
  });

  it("builds a gmail compose link without putting words in the url path", () => {
    const launch = launchFor(
      { kind: "email", to: "sam", subject: "dinner", body: "hello", send: true },
      SAMPLE_CONTACTS,
    );
    assert.ok(launch);
    assert.equal(launch.href, "mailto:sam@example.com?subject=dinner&body=hello");
    assert.equal(launch.mode, "system");
    assert.equal(launch.href.includes("mail.google.com"), false);
  });

  it("dials a contact", () => {
    const launch = launchFor({ kind: "call", to: "mom" }, SAMPLE_CONTACTS);
    assert.equal(launch?.href, "tel:+14155550199");
    assert.equal(launch?.mode, "system");
  });
});
