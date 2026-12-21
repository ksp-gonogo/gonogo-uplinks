import { expectNoA11yViolations } from "@ksp-gonogo/ui-kit/testing";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HISTORY_MARK_TEXT, HistoryMark } from "./HistoryMark.js";

describe("HistoryMark", () => {
  it("is named by its text and shows it on keyboard focus", async () => {
    const { container } = render(<HistoryMark />);
    const mark = screen.getByRole("img", { name: HISTORY_MARK_TEXT });
    expect(HISTORY_MARK_TEXT).toBe("Rebuilt from game data; some elements may be wrong");
    act(() => mark.focus());
    expect(document.body.textContent).toContain(HISTORY_MARK_TEXT);
    await expectNoA11yViolations(container);
  });
});
