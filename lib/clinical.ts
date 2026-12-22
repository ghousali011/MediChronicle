export const clinicalModes = [
  "General review",
  "Medication reconciliation",
  "Lab trends",
  "Symptom timeline",
  "Care gaps",
] as const;
export const clinicalQuestions: Record<
  (typeof clinicalModes)[number],
  string[]
> = {
  "General review": [
    "Which conditions are documented, and when?",
    "What reactions or allergies are recorded?",
    "Which patient reports need confirmation?",
  ],
  "Medication reconciliation": [
    "Compare prescribed medicines with reported use by date.",
    "Which medication changes or discrepancies need clarification?",
    "What benefits and adverse reactions were reported?",
  ],
  "Lab trends": [
    "Compare repeated tests by date, preserving units and reference ranges.",
    "Which results are explicitly flagged in the reports?",
    "Which results cannot be compared reliably?",
  ],
  "Symptom timeline": [
    "When were similar symptoms previously reported?",
    "Compare symptom severity and reported outcomes over time.",
    "What happened at previous consultations for these symptoms?",
  ],
  "Care gaps": [
    "Which follow-ups were recorded and what evidence shows completion?",
    "Which records conflict or lack dates?",
    "What questions could clarify missing history?",
  ],
};
export const handoverPrompt =
  "Prepare a concise clinical handover for the receiving clinician. Use the headings Situation, Background, Medication and safety, Follow-up and uncertainties. Compare relevant dated findings and preserve original units. Label patient reports, separate prescribed medicines from confirmed use and avoid inferring completion. Cite representative original source numbers. No new diagnoses or treatment recommendations.";
