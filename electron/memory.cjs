const { randomUUID } = require("node:crypto");
module.exports = {
  decisionSave(projectId, values) {
    this.project(projectId);
    if (
      typeof values.title !== "string" ||
      !values.title.trim() ||
      values.title.length > 150 ||
      typeof values.content !== "string" ||
      !values.content.trim() ||
      values.content.length > 20000
    )
      throw Error("Decision title and content are required");
    let source = null;
    if (values.sourcePath) {
      const file = this.fileRead(projectId, values.sourcePath);
      source = { type: "file", path: file.path, hash: file.hash };
    }
    if (values.taskId) {
      const task = this.data.tasks.find(
        (t) => t.id === values.taskId && t.projectId === projectId,
      );
      if (!task) throw Error("The source task does not belong to this project");
      source = { type: "task", id: task.id, title: task.title };
    }
    if (values.verified && !source)
      throw Error("Choose a source file or task for a verified decision");
    const id = randomUUID(),
      createdAt = new Date().toISOString(),
      file = "arkelab-decision-" + id + ".md";
    const record = {
      id,
      projectId,
      title: values.title.trim(),
      file,
      source,
      verification: values.verified ? "user-verified" : "unverified",
      createdAt,
      version: 1,
    };
    const content = `# ${record.title}\n\nDurum: ${record.verification === "user-verified" ? "Verified by the user" : "Unverified decision"}\nTarih: ${createdAt}\nKaynak: ${source ? JSON.stringify(source) : "Not specified"}\n\n${values.content}\n`;
    this.fileWrite(projectId, file, content, null);
    this.data.decisions.push(record);
    return this.save();
  },
  recordsClear(type) {
    if (!["usage", "runs"].includes(type))
      throw Error("Only usage or run history can be cleared");
    if (this.data.runs.some((r) => r.status === "running"))
      throw Error("Stop the running recipes first");
    this.data[type] = [];
    return this.save();
  },
};
