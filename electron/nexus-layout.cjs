function validate(value){
 if(!value||!['landscape','portrait'].includes(value.orientation)||!value.nodes||typeof value.nodes!=='object'||Array.isArray(value.nodes)||Object.keys(value.nodes).length>300)throw Error('Invalid Nexus layout');
 const nodes={};for(const [id,item] of Object.entries(value.nodes)){if(!/^[a-zA-Z0-9:_-]{1,150}$/.test(id)||['__proto__','constructor','prototype'].includes(id)||!item||!['x','y','w','h'].every(k=>Number.isFinite(item[k]))||Math.abs(item.x)>30000||Math.abs(item.y)>30000||item.w<200||item.w>2400||item.h<40||item.h>1800)throw Error('Invalid Nexus panel size');nodes[id]={x:item.x,y:item.y,w:item.w,h:item.h};}
 const hidden=value.hidden===undefined?[]:value.hidden;
 if(!Array.isArray(hidden)||hidden.length>300||hidden.some(id=>typeof id!=='string'||!/^[a-zA-Z0-9:_-]{1,150}$/.test(id)||['__proto__','constructor','prototype'].includes(id)))throw Error('Invalid Nexus panel list');
 const extra={};if(value.cameraVersion===1)extra.cameraVersion=1;if(value.styleVersion!==undefined){if(![4,5].includes(value.styleVersion))throw Error('Invalid Nexus view version');extra.styleVersion=value.styleVersion;}
 if(value.notes!==undefined){if(!Array.isArray(value.notes)||value.notes.length>30||value.notes.some(n=>!n||typeof n.id!=='string'||!/^note:[a-zA-Z0-9_-]{1,80}$/.test(n.id)||typeof n.text!=='string'||n.text.length>3000)||new Set(value.notes.map(n=>n.id)).size!==value.notes.length)throw Error('Invalid Nexus notes');extra.notes=value.notes.map(({id,text})=>({id,text}));}
 if(value.view!==undefined){const v=value.view;if(!v||!Number.isFinite(v.x)||!Number.isFinite(v.y)||Math.abs(v.x)>100000||Math.abs(v.y)>100000||!Number.isFinite(v.zoom)||v.zoom<.15||v.zoom>1.6)throw Error('Invalid Nexus view');extra.view={x:v.x,y:v.y,zoom:v.zoom};}
 if(value.preset!==undefined){if(!['studio','grid'].includes(value.preset))throw Error('Invalid Nexus layout');extra.preset=value.preset;}
 if(value.board!==undefined){boardKey(value.board,value.orientation);extra.board=value.board;}
 return {orientation:value.orientation,nodes,hidden:[...new Set(hidden)],...extra};
}
function bookmarks(value){
 if(!Array.isArray(value)||value.length>12)throw Error('At most 12 favorites can be added');
 return value.map(item=>{if(!item||typeof item.title!=='string'||!item.title.trim()||item.title.length>40)throw Error('Favorite name must be 1–40 characters');return {title:item.title.trim(),url:require('./nexus-browser.cjs').mediaUrl(item.url)};});
}
function boardKey(board='all',orientation){if(board!=='all'&&!/^project:[a-zA-Z0-9_-]{1,100}$/.test(board))throw Error('Invalid Nexus project board');return board==='all'?orientation:board+':'+orientation;}
function checkBoard(s,board='all'){boardKey(board,'landscape');if(board.startsWith('project:')&&!s.data.projects.some(p=>'project:'+p.id===board))throw Error('Project board not found');return board;}
function load(s,a){const board=checkBoard(s,a.board),key=boardKey(board,a.orientation);if(!['landscape','portrait'].includes(a.orientation))throw Error('Invalid screen orientation');let stored=s.data.nexusLayouts?.[key]||{nodes:{}};
 if(a.referenceVersion===5&&stored.styleVersion!==5){if(Object.keys(stored.nodes||{}).length){s.data.nexusLayoutHistory||={};const history=s.data.nexusLayoutHistory[key]||=[];if(!history.some(v=>v.styleVersion===stored.styleVersion)){history.push(structuredClone(stored));s.save();}}stored={nodes:{},hidden:[],notes:stored.notes||[],styleVersion:5,preset:'studio'};}
 if(a.referenceVersion===4&&stored.styleVersion!==4){if(Object.keys(stored.nodes||{}).length){s.data.nexusLayoutArchive||={};if(!s.data.nexusLayoutArchive[key]){s.data.nexusLayoutArchive[key]=structuredClone(stored);s.save();}}stored={nodes:{},hidden:[],notes:stored.notes||[],styleVersion:4,preset:'studio'};}
 if(a.cameraVersion===1&&stored.cameraVersion!==1){stored={...stored,cameraVersion:1};delete stored.view;}
 return {...validate({...stored,orientation:a.orientation,board,notes:s.data.nexusNotes?.[board]||stored.notes||[]}),hasPreviousLayout:!!(s.data.nexusLayoutHistory?.[key]?.length||s.data.nexusLayoutArchive?.[key])};}
function save(s,a){const board=checkBoard(s,a.board),layout=validate({...a,board}),key=boardKey(board,layout.orientation);(s.data.nexusLayouts||={})[key]=layout;if(layout.notes)(s.data.nexusNotes||={})[board]=layout.notes;s.save();return {saved:true};}
function restore(s,a){const board=checkBoard(s,a.board),key=boardKey(board,a.orientation),old=(a.referenceVersion===5?s.data.nexusLayoutHistory?.[key]?.at(-1):null)||s.data.nexusLayoutArchive?.[key];if(!old)throw Error('Previous layout not found');return {...validate({...old,orientation:a.orientation,board,styleVersion:a.referenceVersion===5?5:4,notes:s.data.nexusNotes?.[board]||old.notes||[]}),hasPreviousLayout:true};}
module.exports={validate,bookmarks,boardKey,load,save,restore};
