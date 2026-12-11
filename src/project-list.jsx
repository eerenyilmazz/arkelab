import { msg } from './i18n.mjs';
import React from 'react';
import { ChevronRight, Folder, FolderGit2, FolderPlus, Settings2, Trash2 } from 'lucide-react';

export function displayProjectName(project, projects) {
  const isOrganizationCopy = item => item.github?.organizationManaged &&
    item.github.name?.toLowerCase() === 'arke-labs/arkhelab';
  if (project.kind === 'arkelab-source' && projects.some(isOrganizationCopy)) return "ArkeLab · Local source";
  if (isOrganizationCopy(project) && projects.some(item => item.kind === 'arkelab-source')) return "ArkeLab · GitHub";
  return project.name;
}

export function ProjectList({ state, project, select, onAdd, onManage, onRemove, sectionOpen = true, onToggleSection }) {
  const projects = [...(state.projects || [])].sort((a,b) => a.name.localeCompare(b.name, 'tr'));
  return <section className={'side-section project-list'+(sectionOpen?'':' is-section-closed')} aria-label={msg("m_30bcb5bccd3e2e26")}>
    <header>{onToggleSection ? <button type="button" className="tree-section" aria-expanded={sectionOpen} onClick={onToggleSection}><ChevronRight size={13} className={sectionOpen?'tree-open':''}/><span>{msg("m_30bcb5bccd3e2e26")}</span></button> : <span>{msg("m_30bcb5bccd3e2e26")}</span>}<div><button aria-label={msg("m_f7b90fd042f3e499")} title={msg("m_f7b90fd042f3e499")} onClick={()=>onAdd({type:'project',company:true})}><FolderPlus size={14}/></button><button aria-label={msg("m_9f3421bdbc46ba3c")} title={msg("m_9f3421bdbc46ba3c")} onClick={onManage}><Settings2 size={14}/></button></div></header>
    {sectionOpen && <div className="project-list-scroll"><div className="tree-projects">{projects.map(item => {
      const name = displayProjectName(item, projects);
      const ProjectIcon = item.github ? FolderGit2 : Folder;
      const team = state.company?.projectTeams?.[item.id];
      const template = state.company?.templates.find(entry => entry.id === (team?.templateIds?.[0] || team?.components?.[0]?.templateId || team?.templateId));
      return <span key={item.id} className="tree-project-row"><button title={template ? msg("m_75414c222f58efca", { value0: (name), value1: (template.name) }) : name} aria-current={project===item.id?'page':undefined} className={'tree-project '+(project===item.id?'active':'')} onClick={()=>select(item.id)}><ProjectIcon size={14}/><span>{name}</span>{team?.roleIds.length>0&&<small>{team.roleIds.length}</small>}</button>{onRemove && item.kind !== 'arkelab-source' && <button type="button" className="tree-remove" aria-label={msg("m_def25259f7e508a7") + name} title={msg("m_081f0e95477315f6")} onClick={() => onRemove(item)}><Trash2 size={13}/></button>}</span>;
    })}{!projects.length&&<button className="tree-empty" onClick={()=>onAdd({type:'project',company:true})}>{msg("m_e9adc70a6c3fa5e0")}</button>}</div></div>}
  </section>;
}
