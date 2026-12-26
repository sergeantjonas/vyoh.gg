import { render, screen } from "@testing-library/react";
import { configureAxe } from "jest-axe";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { DisclaimersLink } from "./disclaimers-link";

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    hash,
    ...rest
  }: { to: string; hash: string; className?: string; children: ReactNode }) => (
    <a href={`${to}#${hash}`} {...rest} />
  ),
}));

describe("DisclaimersLink", () => {
  it("points at the disclaimers on the status page without axe violations", async () => {
    const { container } = render(<DisclaimersLink />);
    expect(screen.getByRole("link", { name: "Disclaimers" }).getAttribute("href")).toBe(
      "/status#disclaimers"
    );
    const axe = configureAxe({ rules: { "color-contrast": { enabled: false } } });
    expect((await axe(container)).violations).toEqual([]);
  });
});
