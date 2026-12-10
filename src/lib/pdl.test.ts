import { describe, it, expect } from "vitest";
import { computeScore, DATES, ALL_DATES, filterByDate } from "./pdl";
const KB = 1024;
const file = (path: string, size = 10) => ({ path, type: "blob", size });
describe("computeScore", () => {
  it("full repo is 100", () => {
    const t = [file("src/app.py", 100 * KB), file("README.md"), file("docs/a.md"), file("img.png"), file("LICENSE")];
    expect(computeScore({ description: "x" }, t).percent).toBe(100);
  });
  it("code is worth 40 and half the code earns 20", () => {
    expect(computeScore({ description: null }, [file("main.py", 50 * KB)]).percent).toBe(20);
    expect(computeScore({ description: null }, [file("main.py", 900 * KB)]).percent).toBe(40);
  });
  it("videos, images and documents never count as code", () => {
    expect(computeScore({ description: null }, [file("demo.mp4", 9000 * KB), file("data.json", 900 * KB)]).percent).toBe(0);
  });
  it("README is worth 15, description 10, LICENSE 10, an image 10", () => {
    expect(computeScore({ description: null }, [file("README.md")]).percent).toBe(15);
    expect(computeScore({ description: "x" }, []).percent).toBe(10);
    expect(computeScore({ description: null }, [file("LICENSE")]).percent).toBe(10);
    expect(computeScore({ description: null }, [file("capturas/a.png")]).percent).toBe(10);
  });
  it("PDF, PPTX or a docs/doc folder count as documentation (15)", () => {
    expect(computeScore({ description: null }, [file("x.pdf")]).percent).toBe(15);
    expect(computeScore({ description: null }, [file("x.pptx")]).percent).toBe(15);
    expect(computeScore({ description: null }, [file("docs/a.md")]).percent).toBe(15);
    expect(computeScore({ description: null }, [file("doc/a.md")]).percent).toBe(15);
  });
  it("review ends with a period and names what is missing", () => {
    const r = computeScore({ description: null }, [file("main.py", 100 * KB)]).review;
    expect(r.endsWith(".")).toBe(true);
    expect(r).toContain("README");
    expect(r).toContain("LICENSE");
  });
});

describe("dates", () => {
  it("includes February 11, 2027 and retains the existing dates", () => {
    expect(DATES).toEqual(["26/11/26", "17/12/26", "11/02/27"]);
  });

  it("filters registrations for February 11, 2027", () => {
    const rows = [{ date: "26/11/26" }, { date: "11/02/27" }, { date: "17/12/26" }];
    expect(filterByDate(rows, "11/02/27")).toEqual([{ date: "11/02/27" }]);
  });

  it("filter by date keeps only that date", () => {
    const rows = [{ date: "26/11/26" }, { date: "17/12/26" }, { date: "26/11/26" }];
    expect(filterByDate(rows, "17/12/26")).toEqual([{ date: "17/12/26" }]);
    expect(filterByDate(rows, "26/11/26")).toHaveLength(2);
  });

  it('"Todas" keeps every row', () => {
    const rows = [{ date: "26/11/26" }, { date: "17/12/26" }];
    expect(filterByDate(rows, ALL_DATES)).toHaveLength(2);
  });
});
