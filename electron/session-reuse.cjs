function reuseRequest(mode){
  if(!['template','snapshot'].includes(mode))throw Error('Choose the record type');
  const common='Save only the work we did in the current agent chat in this terminal for reuse. Determine the relevant source files from the session\'s context; don\'t collect the whole repository or unrelated files. If the scope is unclear, ask me. Review the file contents; don\'t save secrets, .env, dependency/build folders or personal information. First verify the connection with tools.list and project.info. ';
  return common+(mode==='template'
    ? 'Prepare a generator script that asks for the variable details: decide which values need to change, like the project/company name or URL. Create mode="template" with the selected paths and parameters using reuse.propose. Review the files and variables and save to the library with reuse.save. Get the Node.js generator script with reuse.export; write it to a suitable .cjs file in the project with file.write. On later uses the script should ask the questions and create the files without an AI call. Don\'t run the script now. Report the record\'s name, its files, the script path and how to use it with node. '
    : 'Keep the files as they are: use reuse.propose with mode="snapshot", all the relevant files and parameters={}. Don\'t templatize the code\'s content or values. Review the files in scope and save to the library with reuse.save. I should be able to use these files unchanged in another project. Report the record name, the stored files and how to apply them to another project via Templates. ')
    +'The record is added to the local template library; it is not shared, sharing is done through extensions. This request only grants saving. Don\'t say it was saved until reuse.save completes successfully. If binary files are not supported say so clearly; don\'t present this as a full project backup.';
}
function writeReuseRequest(terminals,services,id,mode){
  const terminal=terminals.get(id);
  if(!terminal||terminal.owner!==services||terminal.session.status!=='running'||!['codex','claude','gemini'].includes(terminal.session.provider))throw Error('Choose an open Codex, Claude or Gemini session for this job');
  const prompt=reuseRequest(mode);
  terminal.proc.write('\x1b[200~'+prompt+'\x1b[201~');
  return {id,mode,inserted:true};
}
module.exports={reuseRequest,writeReuseRequest};
