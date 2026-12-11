// Reference composition measured from Symvibe's public tour image. All consoles remain real PTYs.
export function nexusNodes(state,size,direction,selected,hidden=[],preset='studio'){
 const portrait=direction==='portrait',gap=20,tileW=580,tileH=400,cols=portrait?2:3,groupW=cols*tileW+(cols-1)*gap;
 const sessions=state.sessions.filter(s=>s.status==='running'),projects=[...state.projects].sort((a,b)=>sessions.filter(s=>s.projectId===b.id).length-sessions.filter(s=>s.projectId===a.id).length||(b.id===selected)-(a.id===selected)),items=[];
 const cursors=portrait?[200,200]:[420,420];
 projects.filter((p,index)=>sessions.some(s=>s.projectId===p.id)||p.id===selected||(!sessions.length&&index<2)).forEach((p,index)=>{
  const own=sessions.filter(s=>s.projectId===p.id),column=portrait?0:index%2,x=portrait?0:column*(groupW+720),y=portrait?Math.max(...cursors):cursors[column],slots=own.length;
  items.push({id:'p:'+p.id,kind:'project',project:p.id,title:p.name,x,y,w:groupW,h:40});
  for(let i=0;i<slots;i++){
   const session=own[i],row=Math.floor(i/cols),rowCount=Math.min(cols,slots-row*cols),offset=(groupW-(rowCount*tileW+(rowCount-1)*gap))/2,node={id:'t:'+session.id,kind:'terminal',session,project:p.id,title:session.name||session.provider,parent:'p:'+p.id,x:x+offset+(i%cols)*(tileW+gap),y:y+52+row*(tileH+gap),w:tileW,h:tileH};items.push(node);
  }
  cursors[column]=y+52+Math.max(1,Math.ceil(slots/cols))*(tileH+gap)+120;
 });
 const utilityTop=portrait?Math.max(...cursors):preset==='grid'?Math.max(...cursors):850;
 const media={id:'media',kind:'media',title:'Browser',x:portrait?0:preset==='grid'?0:groupW+720,y:portrait?utilityTop+800:preset==='grid'?utilityTop:Math.max(cursors[1],1100),w:portrait?groupW:1000,h:600};
 const kanban={id:'kanban',kind:'kanban',title:'Kanban',x:portrait?0:preset==='grid'?1260:groupW+100,y:utilityTop,w:portrait?groupW:520,h:portrait?740:680};
 items.push(media,kanban);
 return items;
}


export const nexusLandscapeMinWidth=1180;
export const nexusFullWidthRatio=.9;
export function resolveNexusDirection(size,preference='auto'){
 const width=Number(size?.w)||0,height=Number(size?.h)||0;
 if(preference==='landscape'||preference==='portrait')return preference;
 const screenWidth=Number(size?.screenW)||0,leftFullWidth=screenWidth>0&&width<screenWidth*nexusFullWidthRatio;
 return height>width||width<nexusLandscapeMinWidth||leftFullWidth?'portrait':'landscape';
}
export function resizeSpawnDialog(box,dx,dy,viewportHeight){
 const limit=Math.max(280,(Number(viewportHeight)||280)-160);
 return {w:Math.max(280,Math.min(720,Math.round(box.w+dx))),h:Math.max(220,Math.min(limit,Math.round(box.h+dy)))};
}
export function nexusContentBounds(nodes){
 if(!nodes?.length)return null;
 const right=Math.max(...nodes.map(n=>n.x+n.w)),bottom=Math.max(...nodes.map(n=>n.y+n.h)),left=Math.min(...nodes.map(n=>n.x)),top=Math.min(-60,...nodes.map(n=>n.y));
 return {left,top,right,bottom};
}
export function fitNexusCamera(nodes,size,direction){
 const box=nexusContentBounds(nodes),width=Number(size?.w)||0,height=Number(size?.h)||0;
 if(!box||!(width>0)||!(height>0))return {zoom:1,pan:{x:80,y:32}};
 const spanW=box.right-box.left,spanH=box.bottom-box.top,zoom=direction==='portrait'?Math.max(.2,Math.min(.85,(width-150)/spanW)):Math.max(.15,Math.min(1,(width-180)/spanW,(height-210)/spanH));
 return {zoom,pan:{x:(width-spanW*zoom)/2-box.left*zoom,y:55-box.top*zoom}};
}
export const nexusRightChrome=55;
export function nexusCameraFits(view,nodes,size,direction){
 const box=nexusContentBounds(nodes),width=Number(size?.w)||0,height=Number(size?.h)||0,zoom=Number(view?.zoom);
 if(!box||!(zoom>0)||!(width>0)||!(height>0))return false;
 const visibleRight=width-nexusRightChrome,left=view.x+box.left*zoom,right=view.x+box.right*zoom,widthFits=right<=visibleRight&&left<visibleRight-80;
 if(direction==='portrait')return widthFits;
 const top=view.y+box.top*zoom,bottom=view.y+box.bottom*zoom;
 return widthFits&&bottom<=height&&top<height-40;
}
export function nexusViewportChanged(previous,next){
 if(!previous||!(previous.w>0)||!(previous.h>0))return false;
 const dw=Math.abs((Number(next?.w)||0)-previous.w),dh=Math.abs((Number(next?.h)||0)-previous.h);
 return dw>=80||dh>=80||dw/previous.w>=.08||dh/previous.h>=.08;
}
export function placeNewTerminals(nodes,positions){
 const placed=[];
 for(const original of nodes){let n=original;if(n.kind==='terminal'&&!positions[n.id]){const peers=[...nodes.filter(p=>p.kind==='terminal'&&p.project===n.project&&positions[p.id]),...placed.filter(p=>p.kind==='terminal'&&p.project===n.project&&!positions[p.id])];if(peers.some(p=>n.x<p.x+p.w&&n.x+n.w>p.x&&n.y<p.y+p.h&&n.y+n.h>p.y))n={...n,x:Math.min(...peers.map(p=>p.x)),y:Math.max(...peers.map(p=>p.y+p.h))+20};}placed.push(n);}return placed;
}

export function batchTerminalPositions(ids,nodes,projectId,direction){
 const anchor=nodes.find(n=>n.id==='p:'+projectId),own=nodes.filter(n=>n.kind==='terminal'&&n.project===projectId),cols=direction==='portrait'?2:3,w=580,h=400,gap=20,width=Math.min(cols,ids.length)*(w+gap)-gap,x=anchor?.x??own[0]?.x??0;
 let y=own.length?Math.max(...own.map(n=>n.y+n.h))+gap:(anchor?.y??420)+52;
 const height=Math.ceil(ids.length/cols)*(h+gap)-gap,occupied=nodes.filter(n=>!['project','team'].includes(n.kind));
 for(let i=0;i<=occupied.length;i++){const hits=occupied.filter(n=>x<n.x+n.w&&x+width>n.x&&y<n.y+n.h&&y+height>n.y);if(!hits.length)break;y=Math.max(...hits.map(n=>n.y+n.h))+gap;}
 return Object.fromEntries(ids.map((id,i)=>{const count=Math.min(cols,ids.length-Math.floor(i/cols)*cols),offset=(width-(count*(w+gap)-gap))/2;return [id,{x:x+offset+(i%cols)*(w+gap),y:y+Math.floor(i/cols)*(h+gap),w,h}];}));
}
