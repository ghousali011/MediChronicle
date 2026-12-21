// Generate small, synthetic one-page PDFs without external services or private data.
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("demo", { recursive: true });
function pdf(name, lines) {
  const stream = [
    "BT /F 16 Tf 48 730 Td 27 TL",
    ...["SYNTHETIC DEMO ONLY - NOT FOR CLINICAL USE", "", ...lines].map(
      (line) => "(" + line + ") Tj T*",
    ),
    "ET",
  ].join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " + stream.length + " >>\nstream\n" + stream + "\nendstream",
  ];
  let body = "%PDF-1.4\n",
    xref = "xref\n0 6\n0000000000 65535 f \n";
  objects.forEach((o, i) => {
    xref += String(body.length).padStart(10, "0") + " 00000 n \n";
    body += i + 1 + " 0 obj\n" + o + "\nendobj\n";
  });
  writeFileSync(
    "demo/" + name + ".pdf",
    body +
      xref +
      "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
      body.length +
      "\n%%EOF\n",
  );
}
pdf("prescription", [
  "Prescription | Example Clinic",
  "Patient: Alex Example",
  "Date: 2026-02-10",
  "Doctor: Dr. Example | General practice",
  "Documented diagnosis: seasonal allergies",
  "Medication: FictionalMed 5 mg",
  "Dose: one tablet | Frequency: once daily | Duration: 3 days",
  "Route: oral",
  "Recommended test: CBC",
]);
pdf("lab", [
  "Laboratory report | Example Diagnostics",
  "Patient: Alex Example",
  "Report date: 2026-02-12",
  "CBC | Test                 Result              Reference range",
  "Hemoglobin               14 g/dL             12 - 16 g/dL",
  "White blood cells        7.2 K/uL             4 - 11 K/uL",
]);
