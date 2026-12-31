import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { createReportWorkbook } from "../shared/exportWorkbook";

describe("report workbook exports", () => {
  it("creates a valid xlsx package with one sheet", () => {
    const bytes = createReportWorkbook(
      [
        ["Invoice", "Total"],
        ["INV-001", 2350],
      ],
      "Invoice"
    );
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/_rels/workbook.xml.rels",
      "xl/workbook.xml",
      "xl/worksheets/sheet1.xml",
    ]);
    expect(strFromU8(files["xl/workbook.xml"])).toContain('name="Invoice"');
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(sheet).toContain(
      '<c r="A2" t="inlineStr"><is><t xml:space="preserve">INV-001</t></is></c>'
    );
    expect(sheet).toContain('<c r="B2"><v>2350</v></c>');
  });

  it("keeps commas, escapes XML and neutralises formulas", () => {
    const sheet = strFromU8(
      unzipSync(
        createReportWorkbook([["Oil, 5W-30 <synthetic>", "=HYPERLINK(1)", -40]])
      )["xl/worksheets/sheet1.xml"]
    );
    expect(sheet).toContain("Oil, 5W-30 &lt;synthetic&gt;");
    expect(sheet).toContain("'=HYPERLINK(1)");
    expect(sheet).toContain('<c r="C1"><v>-40</v></c>');
  });
});
