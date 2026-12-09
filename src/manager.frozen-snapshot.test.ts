import { describe, expect, it, vi } from "vitest";
import { createManagerHarness, markCallAnswered } from "./manager.test-harness.js";

// OpenClaw deep-freezes gateway responses and tool results. 2026-12-08: the
// status method returned the live call record, it got frozen, and the next
// transcript line threw "Cannot add property 187, object is not extensible"
// from a timer, which crashed the gateway mid-call.
function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const speech = (callId: string, id: string, transcript: string) => ({
  id,
  type: "call.speech" as const,
  callId,
  providerCallId: "request-uuid",
  timestamp: Date.now(),
  transcript,
  isFinal: true,
});

describe("call records handed out of the manager", () => {
  it("findCall and getTranscript return copies, so freezing them leaves the live call writable", async () => {
    const { manager } = await createManagerHarness();
    const { callId } = await manager.initiateCall("callee-a");
    markCallAnswered(manager, callId, "evt-answered");
    manager.processEvent(speech(callId, "evt-1", "Please say your number"));

    deepFreeze(await manager.findCall(callId));
    deepFreeze(await manager.findCall("request-uuid"));
    deepFreeze(await manager.getTranscript(callId));

    manager.processEvent(speech(callId, "evt-2", "Does your number begin with a letter"));

    const live = manager.getCall(callId);
    expect(live?.transcript.map((t) => t.text)).toEqual([
      "Please say your number",
      "Does your number begin with a letter",
    ]);
    expect(live?.processedEventIds).toContain("evt-2");
  });

  it("processEvent logs instead of throwing when an event cannot be applied", async () => {
    const { manager } = await createManagerHarness();
    const { callId } = await manager.initiateCall("callee-b");
    markCallAnswered(manager, callId, "evt-answered-2");
    deepFreeze(manager.getCall(callId));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});

    expect(() => manager.processEvent(speech(callId, "evt-3", "hello"))).not.toThrow();
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining("Failed to process call.speech"),
      expect.stringContaining("not extensible"),
    );
    errors.mockRestore();
  });
});
