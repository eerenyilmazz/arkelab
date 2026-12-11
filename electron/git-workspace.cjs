const { execFile } = require("node:child_process"),
  { promisify } = require("node:util");
const run = promisify(execFile);
async function git(s, id, args) {
  return (
    await run("git", ["-c", "core.quotepath=false", ...args], {
      cwd: s.project(id).path,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 2e6,
    })
  ).stdout;
}
function parseRows(text, map) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((line) => map(line.split("\t")));
}
module.exports = {
  async gitSummary(id) {
    try {
      await git(this, id, ["rev-parse", "--is-inside-work-tree"]);
    } catch {
      return {
        repository: false,
        files: [],
        branch: null,
        ahead: 0,
        behind: 0,
        log: [],
        remotes: [],
      };
    }
    const files = await this.gitFiles(id);
    let branch = null,
      log = [],
      remotes = [],
      branches = [],
      remoteBranches = [],
      tags = [],
      graph = [],
      ahead = null,
      behind = null,
      head = null;
    try {
      head = (await git(this, id, ["rev-parse", "HEAD"])).trim();
    } catch {}
    try {
      branch = (
        await git(this, id, ["symbolic-ref", "--short", "HEAD"])
      ).trim();
    } catch {
      branch = "detached HEAD";
    }
    try {
      log = (await git(this, id, ["log", "-8", "--format=%h%x09%s"]))
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => {
          const [hash, ...message] = line.split("\t");
          return { hash, message: message.join("\t") };
        });
    } catch {}
    try {
      remoteBranches = parseRows(
        await git(this, id, [
          "for-each-ref",
          "--sort=-committerdate",
          "--format=%(refname:short)%09%(subject)",
          "refs/remotes",
        ]),
        ([name, subject]) => ({ name, subject: subject || "" }),
      ).filter((item) => !/\/HEAD$/.test(item.name));
    } catch {}
    try {
      tags = parseRows(
        await git(this, id, [
          "for-each-ref",
          "--sort=-creatordate",
          "--format=%(refname:short)%09%(subject)",
          "refs/tags",
        ]),
        ([name, subject]) => ({ name, subject: subject || "" }),
      );
    } catch {}
    try {
      remotes = (await git(this, id, ["remote"]))
        .trim()
        .split("\n")
        .filter(Boolean);
    } catch {}
    try {
      branches = parseRows(
        await git(this, id, [
          "for-each-ref",
          "--sort=-committerdate",
          "--format=%(refname:short)%09%(HEAD)%09%(upstream:short)%09%(worktreepath)%09%(subject)",
          "refs/heads",
        ]),
        ([name, head, upstream, worktree, subject]) => ({
          name,
          current: head === "*",
          upstream: upstream || null,
          // Checked out in another worktree: git refuses to switch to it here.
          worktree: head !== "*" && worktree ? worktree : null,
          subject: subject || "",
        }),
      );
    } catch {}
    try {
      graph = parseRows(
        await git(this, id, [
          "log",
          "--all",
          "--topo-order",
          "-300",
          "--format=%H%x09%h%x09%P%x09%D%x09%an%x09%aI%x09%s",
        ]),
        ([hash, shortHash, parents, refs, author, date, subject]) => ({
          hash,
          shortHash,
          parents: parents ? parents.split(" ") : [],
          refs: refs ? refs.split(", ").filter(Boolean) : [],
          author,
          date,
          subject: subject || "",
        }),
      );
    } catch {}
    try {
      const counts = (
        await git(this, id, [
          "rev-list",
          "--left-right",
          "--count",
          "HEAD...@{upstream}",
        ])
      )
        .trim()
        .split(/\s+/);
      ahead = Number(counts[0]);
      behind = Number(counts[1]);
    } catch {}
    return { repository: true, files, branch, head, log, remotes, branches, remoteBranches, tags, graph, ahead, behind };
  },
  async gitCommitDetail(id, hash) {
    if (typeof hash !== "string" || !/^[0-9a-f]{7,40}$/.test(hash)) throw Error("Invalid commit");
    const body = await git(this, id, ["show", "-s", "--format=%B", hash]);
    const files = parseRows(
      await git(this, id, ["show", "--format=", "--name-status", "--no-renames", "-m", "--first-parent", hash]),
      ([status, path]) => ({ status: status.slice(0, 1), path }),
    ).filter((file) => file.path);
    return { hash, body: body.trim(), files };
  },
  async gitCommitDiff(id, hash, relative) {
    const detail = await this.gitCommitDetail(id, hash);
    if (!detail.files.some((file) => file.path === relative)) throw Error("The file is not in this commit");
    return git(this, id, ["show", "--format=", "--no-ext-diff", "--no-textconv", "-m", "--first-parent", hash, "--", relative]);
  },
  async gitFileDiff(id, relative, staged) {
    if (typeof relative !== "string" || !relative || /[\0\r\n]/.test(relative))
      throw Error("File path required");
    const files = await this.gitFiles(id),
      file = files.find((f) => f.path === relative);
    if (!file) throw Error("The file is not in the change list");
    if (file.status === "??")
      return "New file\n\n" + this.fileRead(id, relative).content;
    return git(this, id, [
      "diff",
      ...(staged ? ["--cached"] : []),
      "--no-ext-diff",
      "--no-textconv",
      "--",
      relative,
    ]);
  },
};
