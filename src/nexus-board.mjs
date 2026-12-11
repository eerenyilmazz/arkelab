export function boardState(state,board){
 if(!board||board==='all')return state;
 const projects=board.startsWith('project:')?state.projects.filter(p=>p.id===board.slice('project:'.length)):state.projects,ids=new Set(projects.map(p=>p.id));
 return {...state,projects,sessions:state.sessions.filter(s=>ids.has(s.projectId)),tasks:state.tasks.filter(t=>ids.has(t.projectId))};
}
export function projectGroups(nodes){
 return nodes.filter(n=>['project','team'].includes(n.kind)).map(project=>{
  const members=nodes.filter(n=>n.id===project.id||(project.kind==='team'?project.memberIds?.includes(n.id):['terminal','slot'].includes(n.kind)&&n.project===project.project)),x=Math.min(...members.map(n=>n.x))-10,y=Math.min(...members.map(n=>n.y))-10;
  return {id:project.id,project:project.project,title:project.title,x,y,w:Math.max(...members.map(n=>n.x+n.w))-x+10,h:Math.max(...members.map(n=>n.y+n.h))-y+10,members};
 });
}
export function shiftGroup(members,dx,dy){return Object.fromEntries(members.map(n=>[n.id,{x:Math.max(-20000,Math.min(20000,n.x+dx)),y:Math.max(-20000,Math.min(20000,n.y+dy)),w:n.w,h:n.h}]));}
export function boardMap(nodes,size,pan,zoom){
 const left=Math.min(0,...nodes.map(n=>n.x),-pan.x/zoom),top=Math.min(0,...nodes.map(n=>n.y),-pan.y/zoom),right=Math.max(size.w,...nodes.map(n=>n.x+n.w),(size.w-pan.x)/zoom),bottom=Math.max(size.h,...nodes.map(n=>n.y+n.h),(size.h-pan.y)/zoom);
 return {left,top,width:right-left,height:bottom-top,camera:{x:-pan.x/zoom,y:-pan.y/zoom,w:size.w/zoom,h:size.h/zoom}};
}
const compactKinds=['project','team'];
export const isScalableGroup=node=>['project','team'].includes(node?.kind);
// Scales a project/team group around its top-left corner so terminals keep their relative layout.
// The factor is limited so no member leaves the 240x100 (cards: 240x40) .. 2200x1600 size range.
export function scaleGroup(members,factor){
 if(!members?.length||!(factor>0))return {};
 const bounds=n=>({minW:240,minH:compactKinds.includes(n.kind)?40:100,maxW:2200,maxH:1600});
 const lo=Math.max(...members.map(n=>Math.max(bounds(n).minW/n.w,bounds(n).minH/n.h))),hi=Math.min(...members.map(n=>Math.min(bounds(n).maxW/n.w,bounds(n).maxH/n.h)));
 if(lo>hi)return {};
 const f=Math.max(lo,Math.min(hi,factor));
 if((factor<1&&f>=1)||(factor>1&&f<=1)||Math.abs(f-1)<.001)return {};
 const ax=Math.min(...members.map(n=>n.x)),ay=Math.min(...members.map(n=>n.y)),limit=v=>Math.max(-20000,Math.min(20000,Math.round(v)));
 return Object.fromEntries(members.map(n=>[n.id,{x:limit(ax+(n.x-ax)*f),y:limit(ay+(n.y-ay)*f),w:Math.round(n.w*f),h:Math.round(n.h*f)}]));
}
