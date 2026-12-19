// @ts-check
// Pure rules for project decision records.

const TITLE_LIMIT = 150;
const CONTENT_LIMIT = 20000;
const VERIFIED = "user-verified";
const UNVERIFIED = "unverified";

/** @param {any} values */
function assertDecisionInput(values) {
  if (
    typeof values.title !== "string" ||
    !values.title.trim() ||
    values.title.length > TITLE_LIMIT ||
    typeof values.content !== "string" ||
    !values.content.trim() ||
    values.content.length > CONTENT_LIMIT
  )
    throw Error("Decision title and content are required");
}

/**
 * @param {{ id: string, projectId: string, title: string, source: object | null, verified: boolean, createdAt: string }} input
 */
function buildDecision({ id, projectId, title, source, verified, createdAt }) {
  if (verified && !source) throw Error("Choose a source file or task for a verified decision");
  return { id, projectId, title: title.trim(), file: "arkelab-decision-" + id + ".md", source, verification: verified ? VERIFIED : UNVERIFIED, createdAt, version: 1 };
}

/** The Markdown file written next to the record. The labels are kept as they were for existing files. @param {ReturnType<typeof buildDecision>} record @param {string} content */
function decisionMarkdown(record, content) {
  const status = record.verification === VERIFIED ? "Verified by the user" : "Unverified decision";
  const source = record.source ? JSON.stringify(record.source) : "Not specified";
  return `# ${record.title}\n\nDurum: ${status}\nTarih: ${record.createdAt}\nKaynak: ${source}\n\n${content}\n`;
}

module.exports = { assertDecisionInput, buildDecision, decisionMarkdown };
