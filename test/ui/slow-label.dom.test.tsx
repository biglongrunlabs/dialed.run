import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SlowLabel } from "../../src/ui";
import { drawnText, saidText } from "../modules/spoken-text";

/**
 * X3's in-screen label. Where its words sit in a real page, resting and
 * waiting, is `e2e/feed/slow-links.spec.ts`'s: nothing here has a layout.
 */
const POSTED = { shown: "2h ago", said: "2 hours ago" };

describe("SlowLabel", () => {
  it("is the words alone at rest", () => {
    const { container } = render(
      <SlowLabel label="Account" isWaiting={false} />,
    );
    expect(container.getHTML()).toBe("Account");
  });

  it("puts a breathing bracket each side of the words while it waits", () => {
    const { container } = render(<SlowLabel label="Account" isWaiting />);
    expect(container.textContent).toBe("[Account]");
    const brackets = [...container.querySelectorAll(".breathe")];
    expect(brackets.map((bracket) => bracket.textContent)).toStrictEqual([
      "[",
      "]",
    ]);
  });

  it("says the words without the brackets", () => {
    const { container } = render(<SlowLabel label="Account" isWaiting />);
    expect(saidText(container)).toBe("Account");
  });

  it("keeps a pair's drawn and said halves, resting and waiting", () => {
    const { container, rerender } = render(
      <SlowLabel label={POSTED} isWaiting={false} />,
    );
    expect(drawnText(container)).toBe("2h ago");
    expect(saidText(container)).toBe("2 hours ago");

    rerender(<SlowLabel label={POSTED} isWaiting />);
    expect(drawnText(container)).toBe("[2h ago]");
    expect(saidText(container)).toBe("2 hours ago");
  });

  it("takes both brackets out of the line, the opening one drawn back by its width", () => {
    const { container } = render(<SlowLabel label="Account" isWaiting />);
    const [opening, closing] = container.querySelectorAll(".breathe");
    expect(opening).toHaveClass("breathe absolute -translate-x-full pr-1", {
      exact: true,
    });
    expect(closing).toHaveClass("breathe absolute pl-1", { exact: true });
  });

  it("keeps the brackets and the words in one run, for a link that is a flex box", () => {
    const { container } = render(<SlowLabel label="Account" isWaiting />);
    expect(container.children).toHaveLength(1);
    expect(container.firstElementChild).toHaveTextContent("[Account]");
  });
});
