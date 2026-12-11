import { msg } from './i18n.mjs';
import React from 'react';
import {Package,GitBranch,GitMerge,GitCommitHorizontal,Upload,Download,RefreshCw,FileDiff,Rocket,Play,Flag,Plus,Sparkles,CircleDashed,Workflow,Zap,ArrowRightLeft,MessageSquare,Bell,UserCheck,Square,ListChecks,Tag,AlertTriangle,Eraser,FileText,BarChart3,Users} from 'lucide-react';
import './workflow-flow.css';
export const stepNames={npm:'npm script','git-status':'Show Git status','git-fetch':'Fetch origin updates','git-pull':'Update the active branch · ff-only','git-switch':'Switch branch','git-merge':'Merge branch · ff-only','git-stage-tracked':'Stage tracked changes','git-commit':'Commit staged files','git-push':'Push the active branch to origin','personal-publish':'Publish the personal ArkeLab branch','task-transition':'Change the task status','task-comment':'Write a comment on the task',approval:'Wait for approval',notify:'Send notification','service-start':'Start the service','service-stop':'Stop the service','check-preflight':'Pre-start check','check-version':'Check the version bump','check-conflicts':'Check conflicts with main','cleanup-builds':'Delete old update packages','report-handoff':'Write the handoff note','report-usage':'Report token usage','report-team':'Report the team diff'};
export const statusNames={running:'Running',passed:'Completed',failed:'An error occurred',cancelled:'Stopped',cancelling:'Stopping',interrupted:'Left unfinished',pending:'Waiting',waiting:'Waiting for approval'};
const kinds={npm:['script',Package],'git-status':['git',FileDiff],'git-fetch':['git',Download],'git-pull':['git',RefreshCw],'git-switch':['git',GitBranch],'git-merge':['git',GitMerge],'git-stage-tracked':['git',FileDiff],'git-commit':['git',GitCommitHorizontal],'git-push':['git',Upload],'personal-publish':['publish',Rocket],'task-transition':['board',ArrowRightLeft],'task-comment':['board',MessageSquare],notify:['board',Bell],approval:['gate',UserCheck],'service-start':['script',Play],'service-stop':['script',Square],'check-preflight':['check',ListChecks],'check-version':['check',Tag],'check-conflicts':['check',AlertTriangle],'cleanup-builds':['maint',Eraser],'report-handoff':['report',FileText],'report-usage':['report',BarChart3],'report-team':['report',Users]};
const detail=s=>s.type==='npm'||s.type==='service-start'?'npm run '+s.script:s.type==='service-stop'?s.script:s.type==='task-transition'?s.task+' → '+s.to:s.type==='task-comment'?s.task+': '+s.text:s.type==='notify'?s.text:s.type==='cleanup-builds'?'son '+s.keep+' builds kept':s.source||s.branch||s.message||'';
const useTick=active=>{const [now,setNow]=React.useState(Date.now());React.useEffect(()=>{if(!active)return undefined;const timer=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(timer);},[active]);return now;};
const time=(step,now)=>{if(!step?.startedAt)return '';const end=step.finishedAt?new Date(step.finishedAt).getTime():now,ms=Math.max(0,end-new Date(step.startedAt).getTime());return ms<1000?'<1 sn':ms<60000?Math.round(ms/1000)+' sn':Math.floor(ms/60000)+' dk '+Math.round(ms%60000/1000)+' sn';};
const Tick=()=><svg className="wf-tick" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.2 8.6l3.1 3.1 6.5-7"/></svg>;
const Cross=()=><svg className="wf-cross" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>;
const Spinner=()=><svg className="wf-ring" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6"/></svg>;
const marks={passed:<Tick/>,failed:<Cross/>,running:<Spinner/>,cancelling:<Spinner/>,waiting:<span className="wf-wait" aria-hidden="true"/>};
// Steps run in order; `needs` (indexes of earlier steps) only shapes the graph: a step can fan out to several branches and join again.
export function flowLayout(steps){
  const needs=steps.map((s,i)=>{const list=Array.isArray(s.needs)?s.needs.filter(n=>Number.isInteger(n)&&n>=0&&n<i):[i-1];return list.length?list:[-1];});
  const depth=[];steps.forEach((_,i)=>{depth[i]=1+Math.max(...needs[i].map(n=>n<0?0:depth[n]));});
  const used=new Set(needs.flat()),leaves=steps.map((_,i)=>i).filter(i=>!used.has(i)),end=Math.max(0,...depth)+1;
  const columns=Array.from({length:end+1},()=>[]);columns[0].push('start');steps.forEach((_,i)=>columns[depth[i]].push(i));columns[end].push('end');
  const edges=[];needs.forEach((list,i)=>list.forEach(n=>edges.push({from:n<0?'start':n,to:i})));leaves.forEach(i=>edges.push({from:i,to:'end'}));
  return {columns,edges};
}
export function FlowGraph({steps,parameters=[],run=null,onDecide=null}){
  const tick=useTick(!!run&&['running','waiting'].includes(run.status));
  const live=run?.steps||[],finished=live.filter(s=>s.status==='passed').length,percent=run&&steps.length?Math.round(finished/steps.length*100):0;
  const {columns,edges}=React.useMemo(()=>flowLayout(steps),[steps]);
  const canvas=React.useRef(null),holder=React.useRef(null),nodes=React.useRef({}),[paths,setPaths]=React.useState([]),[fit,setFit]=React.useState({scale:1,height:null,clip:true});
  const status=key=>key==='start'?(run?'passed':''):key==='end'?(run?.status==='passed'?'passed':''):live[key]?.status||'';
  React.useLayoutEffect(()=>{
    const measure=()=>{const root=canvas.current,outer=holder.current;if(!root||!outer)return;const natural=root.offsetWidth,scale=Math.min(1,Math.max(.7,(outer.clientWidth-8)/natural));const clip=natural*scale<=outer.clientWidth+1,height=root.offsetHeight*scale;setFit(old=>old.scale===scale&&old.height===height&&old.clip===clip?old:{scale,height,clip});const box=root.getBoundingClientRect();
      setPaths(edges.map(({from,to})=>{const a=nodes.current[from],b=nodes.current[to];if(!a||!b)return null;const p=a.getBoundingClientRect(),q=b.getBoundingClientRect();
        const x1=(p.right-box.left)/scale,y1=(p.top+p.height/2-box.top)/scale,x2=(q.left-box.left)/scale,y2=(q.top+q.height/2-box.top)/scale,mid=(x1+x2)/2;
        const source=status(from),target=status(to),state=source==='failed'?'failed':source==='passed'?(target==='running'||target==='waiting'?'running':'passed'):source==='running'?'running':'idle';
        return {key:from+'>'+to,d:`M${x1} ${y1}C${mid} ${y1},${mid} ${y2},${x2} ${y2}`,x2,y2,state};}).filter(Boolean));};
    measure();const observer=new ResizeObserver(measure);observer.observe(canvas.current);observer.observe(holder.current);return ()=>observer.disconnect();
  },[edges,run]);
  // A wide graph scrolls sideways; keep the step that is running or waiting for approval in view.
  const activeIndex=live.findIndex(item=>item.status==='running'||item.status==='waiting');
  React.useEffect(()=>{const el=nodes.current[activeIndex],box=holder.current;if(activeIndex<0||!el||!box||box.scrollWidth<=box.clientWidth)return;const left=(el.getBoundingClientRect().left-canvas.current.getBoundingClientRect().left);box.scrollTo({left:Math.max(0,left-box.clientWidth/2+el.getBoundingClientRect().width/2),behavior:'smooth'});},[activeIndex,fit.scale]);
  const overall=run?.status==='passed'?'passed':run?.status==='failed'||run?.status==='interrupted'?'failed':run?'running':'idle';
  return <div className="wf-flow" data-run={overall}>
    <header className="wf-head">
      <span className="wf-title"><Workflow size={14}/>{steps.length}{msg("m_d6dd92c131c20ae1")}</span>
      <span className="wf-tag"><Zap size={11}/>{msg("m_c722e9996e88dfa8")}</span>
      {run&&<span className="wf-progress" style={{'--p':percent/100}} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i/><b>{percent}%</b></span>}
    </header>
    {parameters.length>0&&<div className="wf-params"><small>{msg("m_2dba7edb2929942d")}</small>{parameters.map(p=><span key={p.name} className="wf-chip" title={'{{'+p.name+'}}'}>{p.label}{p.default?<code>{p.default}</code>:null}</span>)}</div>}
    <div className="wf-scroll" ref={holder} style={fit.height?{height:fit.height+28,overflowX:fit.clip?'hidden':'auto'}:undefined}><div className="wf-canvas" ref={canvas} style={{transform:'scale('+fit.scale+')'}}>
      <svg className="wf-edges" aria-hidden="true">{paths.map(p=><g key={p.key} data-state={p.state}><path className="wf-edge-base" d={p.d}/><path className="wf-edge-flow" d={p.d} pathLength="1"/><circle cx={p.x2} cy={p.y2} r="3.5"/></g>)}</svg>
      <ol className="wf-cols" aria-label={msg("m_5cec1e7728f3156a")}>{columns.map((column,c)=><li key={c} className="wf-col"><ul>{column.map(key=>{
        if(key==='start')return <li key={key} ref={el=>{nodes.current.start=el;}} className="wf-step wf-start" style={{'--i':c}} data-state={status('start')||undefined}>
          <div className="wf-orb"><span className="wf-dot"><Play size={16}/></span><strong>{msg("m_296ccc7ac21e386c")}</strong></div></li>;
        if(key==='end')return <li key={key} ref={el=>{nodes.current.end=el;}} className="wf-step wf-end" style={{'--i':c}} data-state={status('end')||undefined} title={msg("m_a539d6f78b2a95dc")}>
          <div className="wf-orb"><span className="wf-dot"><Flag size={16}/><i aria-hidden="true"/><i aria-hidden="true"/></span><strong>{msg("m_be8635478a2d52a9")}</strong></div></li>;
        const step=steps[key],[kind,Icon]=kinds[step.type]||['script',Package],state=status(key);
        return <li key={key} ref={el=>{nodes.current[key]=el;}} className="wf-step" style={{'--i':c}} data-kind={kind} data-state={state||undefined}>
          <div className="wf-card-body">
            <div className="wf-row"><span className="wf-dot"><Icon size={14}/></span><strong><em>{String(key+1).padStart(2,'0')}</em>{stepNames[step.type]||step.type}</strong></div>
            {detail(step)&&<code className="wf-cmd"><span aria-hidden="true">$</span>{detail(step)}</code>}
            <div className="wf-meta">{step.timeoutSeconds&&<span className="wf-chip"><small>{step.timeoutSeconds}{msg("m_1928e61fec6d21cd")}</small></span>}{time(live[key],tick)&&<span className="wf-chip wf-time"><small>{time(live[key],tick)}</small></span>}{state&&<span className="wf-state" data-state={state}>{marks[state]||<CircleDashed size={13}/>}{statusNames[state]||state}</span>}</div>
            {state==='running'&&<span className="wf-shimmer" aria-hidden="true"/>}
            {state==='waiting'&&onDecide&&<div className="wf-approve"><button type="button" className="primary" onClick={()=>onDecide(true)}>{msg("m_8f2e0d241da26bd0")}</button><button type="button" onClick={()=>onDecide(false)}>{msg("m_fd78c713b1a0f43f")}</button></div>}
          </div></li>;})}</ul></li>)}</ol>
    </div></div>
  </div>;
}
const categoryNames={quality:'Quality',git:'Git',publish:'Publish',board:'Task',report:'Report',maintenance:'Maintenance'};
export function TemplateGallery({templates=[],installed=[],busy,onAdd}){
  const [category,setCategory]=React.useState('all'),shown=category==='all'?templates:templates.filter(t=>t.category===category),present=[...new Set(templates.map(t=>t.category))];
  return <section className="wf-gallery" aria-label={msg("m_2b085d115654df5a")}>
    <header><span className="wf-spark"><Sparkles size={15}/></span><div><h3>{msg("m_2b085d115654df5a")}</h3><p>{msg("m_901879b864fd1454")}</p></div></header>
    {present.length>1&&<div className="wf-filter" role="group" aria-label={msg("m_cd613d82a1a6621e")}><button type="button" aria-pressed={category==='all'} onClick={()=>setCategory('all')}>{msg("m_f43a65ad826800a3")}<small>{templates.length}</small></button>{present.map(name=><button type="button" key={name} data-category={name} aria-pressed={category===name} onClick={()=>setCategory(name)}>{categoryNames[name]||name}<small>{templates.filter(t=>t.category===name).length}</small></button>)}</div>}
    <div className="wf-cards" key={category}>{shown.map((t,n)=>{const added=installed.includes(t.id);
      return <article key={t.id} className="wf-card" data-category={t.category} data-added={added||undefined} style={{'--n':n}}>
        <h4>{t.name}</h4><p>{t.purpose}</p>
        <div className="wf-mini" aria-hidden="true">{t.steps.map((s,i)=>{const Icon=(kinds[s.type]||['script',Package])[1];return <React.Fragment key={i}>{i>0&&<i style={{'--i':i}}/>}<span style={{'--i':i}} data-kind={(kinds[s.type]||['script'])[0]}><Icon size={12}/></span></React.Fragment>;})}</div>
        <footer><small>{t.steps.length}{msg("m_d6dd92c131c20ae1")}</small><button disabled={busy||added} onClick={()=>onAdd(t)}>{added?<><Tick/>{msg("m_8d30bfe1b823ac0e")}</>:<><Plus size={13}/>{msg("m_55cee4acca235dd9")}</>}</button></footer>
      </article>;})}</div>
  </section>;
}
