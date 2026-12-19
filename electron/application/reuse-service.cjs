// @ts-check
// Moved verbatim from reuse.cjs (ADR-007).
const { expand } = require("../domain/template-placeholders.cjs");

/** Saves working code as a snapshot or parameterized template, reviews agent drafts and plans installing a saved template. */
class ReuseService {
  constructor({ store, projects, scan, files, planFiles, bundles, newId, now = () => new Date().toISOString() }) {
    this.store = store;
    this.projects = projects;
    this.scan = scan;
    this.files = files;
    this.planFiles = planFiles;
    this.bundles = bundles;
    this.newId = newId;
    this.now = now;
  }


  propose(projectId, values) {
    const data = this.store.state();
    // Only a review draft: agents cannot publish library entries through this tool.
    const captured = this.capture(projectId, {
      ...values,
      allFiles: false,
    });
    data.reuseProposals ||= [];
    if (data.reuseProposals.length >= 3)
      throw Error("Review the 3 pending template drafts first");
    const proposal = {
      ...captured,
      proposalId: this.newId(),
      projectId,
      createdAt: this.now(),
    };
    data.reuseProposals.push(proposal);
    this.store.save();
    return {
      proposalId: proposal.proposalId,
      files: captured.draft.files.map((f) => f.path),
      parameters: captured.draft.parameters,
      reviewRequired: true,
      next: "Review the files and variables; save with reuse.save or review under Templates > Agent drafts.",
    };
  }

  proposals(projectId) {
    const data = this.store.state();
    this.projects.get(projectId);
    return (data.reuseProposals || []).filter(
      (p) => p.projectId === projectId,
    );
  }

  accept(projectId, id) {
    const data = this.store.state();
    const proposal = this.proposals(projectId).find(
      (p) => p.proposalId === id,
    );
    if (!proposal) throw Error("No template draft found for this project");
    const existing=data.filePackages.find(p=>p.id===proposal.draft.id&&p.version===proposal.draft.version);
    if(existing&&existing.hash!==proposal.draft.hash)throw Error('The same package version cannot be changed; give a new version number');
    this.bundles.save(proposal.draft);
    data.reuseProposals = data.reuseProposals.filter(
      (p) => p !== proposal,
    );
    return this.store.save();
  }

  dismiss(projectId, id) {
    const data = this.store.state();
    if (!this.proposals(projectId).some((p) => p.proposalId === id))
      throw Error("No draft found for this project");
    data.reuseProposals = data.reuseProposals.filter(
      (p) => p.proposalId !== id,
    );
    return this.store.save();
  }

  capture(projectId, values) {
    if (!["snapshot", "template"].includes(values.mode))
      throw Error("Choose the record type");
    const scan = this.scan(projectId);
    const paths = values.allFiles ? scan.files : values.paths;
    if (values.allFiles && scan.truncated)
      throw Error("The project scan could not complete. Save by selecting the files.");
    const parameters =
      values.mode === "snapshot" ? {} : values.parameters || {};
    const seen = [];
    for (const [key, rule] of Object.entries(parameters)) {
      if (typeof rule.default !== "string" || rule.default.length < 3)
        throw Error("The current value to change must be at least 3 characters");
      if (
        seen.some(
          (value) =>
            value.includes(rule.default) || rule.default.includes(value),
        )
      )
        throw Error("The variables' current values must not contain one another");
      seen.push(rule.default);
      if (
        !paths.some((file) =>
          this.files.read(projectId, file).content.includes(rule.default),
        )
      )
        throw Error(key + " value was not found in the selected files");
    }
    return this.bundles.capture(projectId, {
      ...values,
      id: values.id || "saved." + this.newId(),
      version: values.version || "1.0.0",
      paths,
      parameters,
    });
  }

  planInstall(projectId, bundleId, version, input = {}) {
    const data = this.store.state();
    const bundle = data.filePackages.find(
      (p) => p.id === bundleId && p.version === version,
    );
    if (!bundle) throw Error("Saved template not found");
    const validated = this.bundles.validate(bundle),
      values = {};
    for (const [key, rule] of Object.entries(validated.parameters)) {
      const value = input[key] ?? rule.default;
      if (
        typeof value !== rule.type ||
        String(value).length > 200 ||
        /[\r\n\0]/.test(String(value))
      )
        throw Error(key + " value is invalid");
      if (rule.format === "slug" && !/^[a-z][a-z0-9-]{1,59}$/.test(value))
        throw Error(key + " must be in slug format");
      if (rule.enum && !rule.enum.includes(value))
        throw Error(key + " must be one of the options");
      values[key] = value;
    }
    const effects = validated.files.map((file) => {
      const relative =
          bundle.mode === "snapshot" ? file.path : expand(file.path, values),
        after =
          bundle.mode === "snapshot"
            ? file.content
            : expand(file.content, values);
      const current = this.files.optional(projectId, relative);
      return {
        path: relative,
        after,
        expectedHash: current.hash,
        ...(current.content !== null && current.content !== after
          ? { conflict: true, incoming: after, base: null }
          : {}),
      };
    });
    return this.planFiles(projectId, effects, {
      kind: "reusable-template",
      id: bundle.id,
      version,
      model: false,
    });
  }

  script(bundleId, version) {
    const data = this.store.state();
    const bundle = data.filePackages.find(
      (p) => p.id === bundleId && p.version === version,
    );
    if (!bundle) throw Error("Saved template not found");
    this.bundles.validate(bundle);
    return `// ArkeLab: Node.js 22+, local and model-free. Only creates a new folder.\nconst fs=require('node:fs'),path=require('node:path');\nconst readline=require('node:readline/promises');\nconst bundle=JSON.parse(Buffer.from(${JSON.stringify(Buffer.from(JSON.stringify(bundle)).toString("base64"))},'base64').toString('utf8'));\nconst rl=readline.createInterface({input:process.stdin,output:process.stdout});\n(async()=>{\ntry {\n const typed=path.resolve(await rl.question('New project folder (full path): '));\n // Resolve links that already exist above the target (macOS /var and /tmp are system links) once;\n // a link that appears later is still refused below.\n let existing=path.dirname(typed);while(!fs.existsSync(existing)&&path.dirname(existing)!==existing)existing=path.dirname(existing);\n const destination=path.join(fs.realpathSync(existing),path.relative(existing,typed));\n if(fs.existsSync(destination))throw Error('The target already exists; choose a new folder.');\n const values={};\n for(const [key,rule] of Object.entries(bundle.parameters)){const answer=await rl.question(key+' ['+rule.default+']: ');const value=answer||rule.default;values[key]=rule.type==='number'?Number(value):rule.type==='boolean'?value==='true':value;if(typeof values[key]!==rule.type||String(values[key]).length>200||/[\\r\\n\\0]/.test(String(values[key]))||(rule.enum&&!rule.enum.includes(values[key]))||(rule.format==='slug'&&!/^[a-z][a-z0-9-]{1,59}$/.test(values[key])))throw Error(key+' value is invalid');}\n const render=text=>bundle.mode==='snapshot'?text:text.replace(/\\{\\{([a-z][a-zA-Z0-9_]{0,31})(\\|json)?\\}\\}/g,(all,key,json)=>Object.hasOwn(values,key)?json?JSON.stringify(values[key]):String(values[key]):all);\n const seen=new Set(),files=bundle.files.map(file=>{const relative=render(file.path);if(path.isAbsolute(relative)||relative.split(/[\\\\/]/).includes('..')||/[\\0\\r\\n]/.test(relative))throw Error('Invalid file path');const full=path.resolve(destination,relative);if(!full.startsWith(destination+path.sep))throw Error('Invalid target');const identity=process.platform==='win32'?full.toLowerCase():full;if(seen.has(identity))throw Error('Conflicting file name');seen.add(identity);const content=render(file.content);if(relative.endsWith('.json'))JSON.parse(content);return {full,content};});\n // Fail before creating anything if an existing ancestor is a symlink.\n for(let parent=path.dirname(destination);;parent=path.dirname(parent)){if(fs.existsSync(parent)&&fs.lstatSync(parent).isSymbolicLink())throw Error('Output is not created through a link');if(path.dirname(parent)===parent)break;}\n fs.mkdirSync(destination);\n for(const file of files){fs.mkdirSync(path.dirname(file.full),{recursive:true});fs.writeFileSync(file.full,file.content,{flag:'wx'});}\n console.log(files.length+' files created. No dependencies/commands were run.');\n} catch(error){console.error(error.message);process.exitCode=1;}finally{rl.close();}\n})();\n`;
  }
}

module.exports = { ReuseService };
