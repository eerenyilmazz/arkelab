const fs = require("node:fs");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const hash = (buffer) => createHash("sha256").update(buffer).digest("hex");
function read(s, projectId, file) {
  const root = s.project(projectId).path,
    relative = path.relative(root, fs.realpathSync(file));
  const target = s.fileTarget(projectId, relative, false, true),
    image = /\.(png|jpe?g|webp|gif)$/i.test(target);
  if (fs.statSync(target).size > (image ? 8 * 1024 * 1024 : 64000))
    throw Error("Attachment exceeds the size limit: image 8MB, text 64KB");
  const buffer = fs.readFileSync(target);
  if (
    image &&
    !(
      buffer
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
      (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) ||
      /^GIF8[79]a/.test(buffer.subarray(0, 6).toString()) ||
      (buffer.subarray(0, 4).toString() === "RIFF" &&
        buffer.subarray(8, 12).toString() === "WEBP")
    )
  )
    throw Error("Image file signature not supported");
  const content = image ? null : s.fileRead(projectId, relative).content;
  return {
    file: target,
    relative,
    image,
    bytes: buffer.length,
    hash: hash(buffer),
    content,
  };
}
module.exports = {
  readProjectAttachment: read,
  attachmentPick(sessionId, files) {
    const c = this.client(sessionId);
    if (!Array.isArray(files) || !files.length || files.length > 5)
      throw Error("Choose 1–5 attachments");
    const selected = files.map((file) =>
      read(this.s, c.record.projectId, file),
    );
    this.attachments ||= new Map();
    if (this.attachments.size > 30) this.attachments.clear();
    return selected.map((file) => {
      const record = {
        ...file,
        id: randomUUID(),
        sessionId,
        projectId: c.record.projectId,
        at: Date.now(),
      };
      this.attachments.set(record.id, record);
      return {
        id: record.id,
        name: record.relative,
        kind: record.image ? "image" : "text",
        bytes: record.bytes,
        hash: record.hash,
      };
    });
  },
  attachmentInputs(sessionId, ids) {
    if (
      !Array.isArray(ids) ||
      ids.length > 5 ||
      new Set(ids).size !== ids.length
    )
      throw Error("Attachment list is invalid");
    const records = ids.map((id) => {
      const r = this.attachments?.get(id);
      if (!r || r.sessionId !== sessionId || Date.now() - r.at > 15 * 60000)
        throw Error("Attachment selection is stale; choose again");
      const current = read(this.s, r.projectId, r.file);
      if (current.hash !== r.hash)
        throw Error("The attachment file changed after selection; review it again");
      return r;
    });
    for (const r of records) this.attachments.delete(r.id);
    return records.map((r) =>
      r.image
        ? { type: "localImage", path: r.file }
        : {
            type: "text",
            text: `Project file explicitly attached by the user: ${r.relative}\nSHA-256: ${r.hash}\n\n${r.content}`,
          },
    );
  },
};
