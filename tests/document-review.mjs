import { test } from "node:test";
import assert from "node:assert/strict";
import { calendar, reviewDocument } from "../lib/document-review.ts";
const cbc = `Regd. No. 123
Demo Laboratory
Sample Letterhead
Mr. Test Patient
Age / Sex : 27 YRS / M
Collected on : 17/10/2024
Reported on : 17/10/2024 04:55 PM
COMPLETE BLOOD COUNT (CBC)
TEST VALUE UNIT REFERENCE
HEMOGLOBIN 15 g/dl 13 - 17
TOTAL LEUKOCYTE COUNT 5,100 cumm 4,800 - 10,800
DIFFERENTIAL LEUCOCYTE COUNT
NEUTROPHILS 79 % 40 - 80
LYMPHOCYTE L 18 % 20 - 40
EOSINOPHILS 1 % 1 - 6
MONOCYTES L 1 % 2 - 10
BASOPHILS 1 % < 2
PLATELET COUNT 3.5 lakhs/cumm 1.5 - 4.1
TOTAL RBC COUNT 5 million/cumm 4.5 - 5.5
HEMATOCRIT VALUE, HCT 42 % 40 - 50
MEAN CORPUSCULAR VOLUME, MCV 84.0 fL 83 - 101
MEAN CELL HAEMOGLOBIN, MCH 30.0 Pg 27 - 32
MEAN CELL HAEMOGLOBIN CON, MCHC H 35.7 % 31.5 - 34.5
Clinical Notes:
Possible causes of abnormal parameters:
Page 1 of 2`;
test("CBC recovers all 13 rows from two duplicate hemoglobin entries", () => {
  const { data, count } = reviewDocument(
    "Lab",
    {
      Items: JSON.stringify([
        { name: "HEMOGLOBIN", value: "15.0" },
        { name: "HEMOGLOBIN", value: "15" },
      ]),
    },
    cbc,
    "Different profile",
  );
  assert.equal(count, 13);
  assert.equal(data.Date, "2024-10-17T16:55");
  assert.equal(data["Collection date"], "2024-10-17");
  assert.equal(data.Laboratory, "Demo Laboratory");
  assert.equal(data.Patient, "Mr. Test Patient");
  assert.equal(data.OCR, cbc);
  assert.match(data.Uncertainty, /differs/);
  assert.match(data.Uncertainty, /missing pages/);
  const rows = JSON.parse(data.Items);
  assert.deepEqual(
    rows.map((r) => r.value),
    [
      "15",
      "5,100",
      "79",
      "18",
      "1",
      "1",
      "1",
      "3.5",
      "5",
      "42",
      "84.0",
      "30.0",
      "35.7",
    ],
  );
  assert.deepEqual(rows.map((r) => r.flag).filter(Boolean), ["L", "L", "H"]);
  assert.equal(rows[6].range, "< 2");
  assert.equal(rows[7].unit, "lakhs/cumm");
});
test("ambiguous dates stay unresolved", () => {
  assert.equal(calendar("01/04/2024"), "");
  assert.equal(calendar("31/02/2024"), "");
  assert.equal(calendar("10/17/2024"), "2024-10-17");
});
test("unsupported prescription doses and drugs are excluded from structured items", () => {
  const { data, issues } = reviewDocument(
    "Prescription",
    {
      Items: JSON.stringify([
        { name: "Example", strength: "500 mg" },
        { name: "Invented" },
      ]),
    },
    "Example 50 mg\nOther 2 mg",
    "Test",
  );
  assert.deepEqual(JSON.parse(data.Items), [{ name: "Example", strength: "" }]);
  assert.ok(issues.length);
});
