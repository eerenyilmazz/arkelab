// @ts-nocheck
// Moved verbatim from git-workspace.cjs (ADR-007); types are added in a later change.
const { parseRows } = require("../domain/git-output.cjs");

/** The read-only Git view of a project: summary, commit details and diffs. */
class GitWorkspaceService {
  /** @param {{ git: (id: string, args: string[]) => Promise<string>, changedFiles: (id: string) => Promise<any[]>, files: { read: Function } }} deps */
  constructor({ git, changedFiles, files }) {
    this.git = git;
    this.changedFiles = changedFiles;
    this.files = files;
  }


  async summary(id) {
    try {
      await this.git(id, ["rev-parse", "--is-inside-work-tree"]);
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
    const files = await this.changedFiles(id);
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
      head = (await this.git(id, ["rev-parse", "HEAD"])).trim();
    } catch {}
    try {
      branch = (
        await this.git(id, ["symbolic-ref", "--short", "HEAD"])
      ).trim();
    } catch {
      branch = "detached HEAD";
    }
    try {
      log = (await this.git(id, ["log", "-8", "--format=%h%x09%s"]))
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
        await this.git(id, [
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
        await this.git(id, [
          "for-each-ref",
          "--sort=-creatordate",
          "--format=%(refname:short)%09%(subject)",
          "refs/tags",
        ]),
        ([name, subject]) => ({ name, subject: subject || "" }),
      );
    } catch {}
    try {
      remotes = (await this.git(id, ["remote"]))
        .trim()
        .split("\n")
        .filter(Boolean);
    } catch {}
    try {
      branches = parseRows(
        await this.git(id, [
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
        await this.git(id, [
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
        await this.git(id, [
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
  }

  async commitDetail(id, hash) {
    if (typeof hash !== "string" || !/^[0-9a-f]{7,40}$/.test(hash)) throw Error("Invalid commit");
    const body = await this.git(id, ["show", "-s", "--format=%B", hash]);
    const files = parseRows(
      await this.git(id, ["show", "--format=", "--name-status", "--no-renames", "-m", "--first-parent", hash]),
      ([status, path]) => ({ status: status.slice(0, 1), path }),
    ).filter((file) => file.path);
    return { hash, body: body.trim(), files };
  }

  async commitDiff(id, hash, relative) {
    const detail = await this.commitDetail(id, hash);
    if (!detail.files.some((file) => file.path === relative)) throw Error("The file is not in this commit");
    return this.git(id, ["show", "--format=", "--no-ext-diff", "--no-textconv", "-m", "--first-parent", hash, "--", relative]);
  }

  async fileDiff(id, relative, staged) {
    if (typeof relative !== "string" || !relative || /[\0\r\n]/.test(relative))
      throw Error("File path required");
    const files = await this.changedFiles(id),
      file = files.find((f) => f.path === relative);
    if (!file) throw Error("The file is not in the change list");
    if (file.status === "??")
      return "New file\n\n" + this.files.read(id, relative).content;
    return this.git(id, [
      "diff",
      ...(staged ? ["--cached"] : []),
      "--no-ext-diff",
      "--no-textconv",
      "--",
      relative,
    ]);
  }
}

module.exports = { GitWorkspaceService };
