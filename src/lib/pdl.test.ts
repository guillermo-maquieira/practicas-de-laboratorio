import { describe, it, expect } from "vitest";
import { computeScore, DATES, ALL_DATES, filterByDate, orderRows, moveId, sortRows, columnSortAllowed, parseHidden } from "./pdl";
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

describe("order", () => {
  it("sorts from highest to lowest % when the teacher has not reordered", () => {
    const rows = [{ id: "a", position: null, percent: 50 }, { id: "b", position: null, percent: 90 }, { id: "c", position: null, percent: undefined }];
    expect(orderRows(rows).map((r) => r.id)).toEqual(["b", "a", "c"]);
  });
  it("the teacher's manual order wins over %, and new registrations go last", () => {
    const rows = [{ id: "a", position: 1, percent: 90 }, { id: "b", position: 0, percent: 10 }, { id: "new", position: null, percent: 100 }];
    expect(orderRows(rows).map((r) => r.id)).toEqual(["b", "a", "new"]);
  });
  it("dropping a row on another moves it to that place", () => {
    expect(moveId(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveId(["a", "b", "c", "d"], "d", "b")).toEqual(["a", "d", "b", "c"]);
  });
});

describe("column sort", () => {
  const row = (student: string, date: string, percent: number | undefined, approved = false) =>
    ({ student, repo: student, date, percent, review: undefined, approved });
  const rows = [row("Brisa Paez", "11/02/27", 80), row("axel Flores", "17/12/26", undefined, true), row("Tomas Figini", "26/11/26", 68)];
  const names = (r: { student: string }[]) => r.map((x) => x.student.split(" ")[0]);
  it("sorts by student name both ways, ignoring capitals", () => {
    expect(names(sortRows(rows, "student", "asc"))).toEqual(["axel", "Brisa", "Tomas"]);
    expect(names(sortRows(rows, "student", "desc"))).toEqual(["Tomas", "Brisa", "axel"]);
  });
  it("sorts dates chronologically, not as text", () => {
    expect(names(sortRows(rows, "date", "asc"))).toEqual(["Tomas", "axel", "Brisa"]);
  });
  it("sorts by % and keeps rows without a value last in both directions", () => {
    expect(names(sortRows(rows, "percent", "desc"))).toEqual(["Brisa", "Tomas", "axel"]);
    expect(names(sortRows(rows, "percent", "asc"))).toEqual(["Tomas", "Brisa", "axel"]);
  });
  it("sorts by Rinde", () => {
    expect(names(sortRows(rows, "approved", "desc"))[0]).toBe("axel");
  });
});

describe("manual order vs column sorting", () => {
  const auto = [{ position: null }, { position: null }];
  const manual = [{ position: 0 }, { position: null }];
  it("lets visitors sort by column while no manual order exists", () => {
    expect(columnSortAllowed(false, auto)).toBe(true);
  });
  it("turns column sorting off for everyone once rows were ordered manually", () => {
    expect(columnSortAllowed(false, manual)).toBe(false);
  });
  it("never sorts by column with the lock open", () => {
    expect(columnSortAllowed(true, auto)).toBe(false);
    expect(columnSortAllowed(true, manual)).toBe(false);
  });
});

describe("hidden columns", () => {
  it("hides nothing by default", () => {
    expect(parseHidden(undefined)).toEqual([]);
  });
  it("keeps only real column names", () => {
    expect(parseHidden("review,nope,date,review")).toEqual(["date", "review"]);
  });
});
