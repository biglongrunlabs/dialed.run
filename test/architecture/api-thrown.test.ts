import { describe, expect, it } from "vitest";

import { ControlRefusal } from "../../src/lib/control-refusal";
import { PhotoRefusedError } from "../../src/lib/photo-refusal";
import { refusalOf } from "../../src/modules/api/thrown";
import { DeniedLinkError } from "../../src/modules/closet/ops";
import { UnusablePieceError } from "../../src/modules/feed/ops";

/**
 * What the app's API says of an error the server throws (design 378,
 * `src/modules/api/thrown.ts`). `api-thrown.node.test.ts` holds that every
 * error class is given a code here or listed as a reported 500.
 */
describe("the API's thrown refusals", () => {
  it("answers each refusal's code, and nothing for any other throw", () => {
    expect(refusalOf(new DeniedLinkError())).toBe("LINK_DENIED");
    expect(refusalOf(new ControlRefusal("moved on"))).toBe("CONFLICT");
    expect(refusalOf(new UnusablePieceError("retired"))).toBe("CONFLICT");
    expect(
      refusalOf(new PhotoRefusedError("too big", { reason: "too-large" })),
    ).toBe("PAYLOAD_TOO_LARGE");
    expect(refusalOf(new Error("broken"))).toBeUndefined();
    expect(refusalOf("broken")).toBeUndefined();
  });
});
