export function livePmSession(sessions = [], projectId) {
  return sessions.find(session => session.projectId === projectId && session.roleId === 'project-manager' && session.status === 'running');
}

export async function sendPmMessage({ call, sessions, projectId, company, message }) {
  const text = message.trim();
  if (!projectId || !text || text.length > 4000) throw Error('The PM message must be 1–4000 characters');
  let session = livePmSession(sessions, projectId);
  if (!session) {
    const role = company?.roles?.find(item => item.id === 'project-manager');
    if (!role || !company?.projectTeams?.[projectId]?.roleIds?.includes(role.id)) throw Error('No PM role found in this project');
    const installed = await call('provider:detect');
    const preferred = role.preferredProvider || 'codex';
    const provider = [preferred, preferred === 'codex' ? 'claude' : 'codex'].find(id => installed?.some(item => item.id === id && item.installed));
    if (!provider) throw Error('Codex or Claude CLI is not installed for the PM');
    session = await call('terminal:start', { projectId, provider, roleId: role.id });
    if (!session) throw Error('Could not open the PM terminal');
    await call('session:rename', { id: session.id, name: 'PM · ' + (company?.name || 'ArkeLab') });
    await new Promise(resolve => setTimeout(resolve, 800));
  }
  if (!await call('terminal:write', { id: session.id, data: '\x1b[200~' + text + '\x1b[201~' })) throw Error('Could not write the message to the PM terminal');
  await new Promise(resolve => setTimeout(resolve, 250));
  if (!await call('terminal:write', { id: session.id, data: '\r' })) throw Error('Could not send the message to the PM terminal');
  return session;
}
