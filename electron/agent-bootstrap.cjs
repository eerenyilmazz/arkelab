function prepareAgentProject(services,projectId,provider){
  const existing=services.definitionRead(projectId).definition||{},scripts=services.projectScan(projectId).scripts;
  const commands=Object.fromEntries(Object.entries(existing.commands||{}).map(([k,v])=>[k,v.name]));
  if(!commands.start)commands.start=Object.hasOwn(scripts,'dev')?'dev':Object.hasOwn(scripts,'start')?'start':'';
  for(const role of ['test','build'])if(!commands[role]&&Object.hasOwn(scripts,role))commands[role]=role;
  const plan=services.definitionPlan(projectId,{commands,paths:existing.scope?.paths||[],documents:existing.documents||[],doneCriteria:existing.doneCriteria||'Complete the requested work, run the appropriate tests and explain the result.',taskSource:existing.taskSource||'local'},'all');
  if(plan.files.some(file=>file.before!==file.after))services.filesApply(plan.id,plan.hash);
  // Agent tool policy (ADR-006) is Claude-only: add or remove the project's PreToolUse hook to match the setting.
  if(provider==='claude')require('./agent-policy.cjs').sync(services,projectId,services.data.preferences.agentToolPolicy===true);
  if(!services.data.preferences.agentTools)return;
  // A terminal needs MCP setup only for its own provider. An explicit project setup can configure all three.
  for(const selected of ['codex','claude','gemini']){
    if(provider&&selected!==provider)continue;
    if(services.aiToolsList(projectId,selected).servers.some(server=>server.name==='arkelab'))continue;
    const mcp=services.aiToolsPlan(projectId,{
      provider:selected,kind:'mcp',name:'arkelab',transport:'stdio',
      command:'node',args:['arkelab-agent/mcp.cjs'],
    });
    services.aiToolsApply(mcp.id,mcp.hash);
  }
}
module.exports={prepareAgentProject};
