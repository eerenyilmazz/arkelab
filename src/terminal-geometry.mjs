// xterm 6 mouse coordinates are CSS cell coordinates, independent of an ancestor canvas transform.
export function normalizeTerminalMouse(event,screen){
 if(!screen?.offsetWidth||!screen?.offsetHeight)return;
 const box=screen.getBoundingClientRect(),sx=box.width/screen.offsetWidth,sy=box.height/screen.offsetHeight;
 if(!Number.isFinite(sx)||!Number.isFinite(sy)||sx<=0||sy<=0||Math.abs(sx-1)<.0001&&Math.abs(sy-1)<.0001)return;
 if(event.arkeScreenX===undefined)Object.defineProperties(event,{arkeScreenX:{configurable:true,value:event.clientX},arkeScreenY:{configurable:true,value:event.clientY}});
 Object.defineProperties(event,{clientX:{configurable:true,value:box.left+(event.clientX-box.left)/sx},clientY:{configurable:true,value:box.top+(event.clientY-box.top)/sy}});
}
export function bindTerminalMouseScale(host){
 let dragging=false;
 const handle=event=>{const inside=host.contains(event.target);if(event.type==='mousedown')dragging=inside&&event.button===0;if(inside||dragging)normalizeTerminalMouse(event,host.querySelector('.xterm-screen'));if(event.type==='mouseup')dragging=false;};
 const names=['mousedown','mousemove','mouseup','click','dblclick','contextmenu'];for(const name of names)window.addEventListener(name,handle,true);
 return()=>{for(const name of names)window.removeEventListener(name,handle,true);};
}
