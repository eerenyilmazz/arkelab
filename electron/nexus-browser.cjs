const {createHash}=require('node:crypto');
function mediaUrl(value){
 if(typeof value!=='string'||value.length>2048)throw Error('Enter an HTTPS video or site address');
 const url=new URL(value);
 const loopback=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 if(url.username||url.password||!(url.protocol==='http:'&&loopback)&& (url.protocol!=='https:'||/^(localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|\[)/i.test(url.hostname)||url.hostname.endsWith('.local')))throw Error('Enter a public HTTPS or local localhost HTTP address');
 return url.href;
}
function visibility(current,visible){if(current.visible===visible)return;current.view.setVisible(visible);current.inspector?.setVisible(visible);current.visible=visible;}
class NexusBrowser{
 constructor(win,electron){this.win=win;this.electron=electron;this.current=null;}
 status(owner){const c=this.current;if(!c||c.owner!==owner)return {connected:false};return {connected:true,url:c.view.webContents.getURL(),title:c.view.webContents.getTitle(),loading:c.loading,error:c.error,inspector:!!c.inspector,muted:c.view.webContents.isAudioMuted(),canGoBack:c.view.webContents.navigationHistory.canGoBack(),canGoForward:c.view.webContents.navigationHistory.canGoForward()};}
 async open(owner,url,profileId){
  const target=mediaUrl(url);if(this.current&&this.current.owner!==owner)this.close();
  if(!this.current){
   const session=this.electron.session.fromPartition('persist:arkelab-nexus-'+createHash('sha256').update(profileId).digest('hex').slice(0,20));
   session.setPermissionRequestHandler((_wc,_permission,done)=>done(false));session.setPermissionCheckHandler(()=>false);session.setDevicePermissionHandler(()=>false);session.on('will-download',event=>event.preventDefault());
   const view=new this.electron.WebContentsView({webPreferences:{session,nodeIntegration:false,contextIsolation:true,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,webviewTag:false}});
   const current={owner,view,loading:true,error:null};this.current=current;
   view.webContents.setWindowOpenHandler(({url})=>{try{const target=mediaUrl(url);view.webContents.loadURL(target).catch(()=>{});}catch{}return {action:'deny'};});
   view.webContents.on('will-navigate',(event,value)=>{try{mediaUrl(value);}catch{event.preventDefault();}});
   view.webContents.on('will-redirect',(event,value)=>{try{mediaUrl(value);}catch{event.preventDefault();}});
   view.webContents.on('did-finish-load',()=>view.webContents.setZoomFactor(current.pageScale||1));
   view.webContents.on('did-start-loading',()=>{current.loading=true;current.error=null;});view.webContents.on('did-stop-loading',()=>current.loading=false);
   view.webContents.on('did-fail-load',(_event,code,description,_url,mainFrame)=>{if(mainFrame&&code!==-3){current.error=description;current.loading=false;}});
   this.win.contentView.addChildView(view);visibility(current,false);
  }
  const c=this.current;c.loading=true;c.error=null;
  c.view.webContents.loadURL(target).catch(error=>{if(this.current===c){c.error=error.message;c.loading=false;}});
  return this.status(owner);
 }
 bounds(owner,value){
  const c=this.current;if(!c||c.owner!==owner)return;
  if(value.hidden){visibility(c,false);return;}
  const size=this.win.getContentBounds();
  if(!['x','y','width','height'].every(k=>Number.isFinite(value[k]))||value.x<0||value.y<58||value.width<120||value.height<80||value.x+value.width>size.width||value.y+value.height>size.height){visibility(c,false);return;}
  const bounds=Object.fromEntries(['x','y','width','height'].map(key=>[key,Math.round(value[key])]));c.hostBounds={...bounds};
  const pageScale=Number.isFinite(value.pageScale)?Math.max(.25,Math.min(1.6,value.pageScale)):(c.pageScale||1);if(c.pageScale!==pageScale){c.view.webContents?.setZoomFactor(pageScale);c.pageScale=pageScale;}
  if(c.inspector){const width=Math.max(120,Math.floor(bounds.width*.55));c.inspector.setBounds({x:bounds.x+width,y:bounds.y,width:bounds.width-width,height:bounds.height});bounds.width=width;}
  if(!c.bounds||Object.keys(bounds).some(key=>bounds[key]!==c.bounds[key])){c.view.setBounds(bounds);c.bounds=bounds;}visibility(c,true);
 }
 control(owner,action){
  const c=this.current;if(!c||c.owner!==owner)throw Error('Open the browser first');
  const wc=c.view.webContents,history=wc.navigationHistory;
  if(action==='back'||action==='forward'){
   const offset=action==='back'?-1:1;if(history.canGoToOffset(offset)){mediaUrl(history.getEntryAtIndex(history.getActiveIndex()+offset).url);history.goToOffset(offset);}
  }else if(action==='reload')wc.reload();else if(action==='stop')wc.stop();else if(action==='inspect'){
   if(!c.inspector&&(!c.hostBounds||c.hostBounds.width<400))throw Error('Enlarge the browser panel for Web Inspector');if(c.inspector){wc.closeDevTools();this.win.contentView.removeChildView(c.inspector);if(!c.inspector.webContents.isDestroyed())c.inspector.webContents.close();c.inspector=null;}
   else{const view=new this.electron.WebContentsView({webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true}});view.setVisible(false);this.win.contentView.addChildView(view);wc.setDevToolsWebContents(view.webContents);c.inspector=view;wc.openDevTools({mode:'detach',activate:false});view.setVisible(!!c.visible);}
   if(c.hostBounds)this.bounds(owner,c.hostBounds);
  }else throw Error('Invalid browser operation');
  return this.status(owner);
 }
 mute(owner,muted){if(this.current?.owner===owner)this.current.view.webContents.setAudioMuted(!!muted);return this.status(owner);}
 hide(){if(this.current)visibility(this.current,false);}
 close(){const c=this.current;if(!c)return;this.current=null;if(c.inspector){c.view.webContents.closeDevTools();this.win.contentView.removeChildView(c.inspector);if(!c.inspector.webContents.isDestroyed())c.inspector.webContents.close();}this.win.contentView.removeChildView(c.view);if(!c.view.webContents.isDestroyed())c.view.webContents.close();}
}
module.exports={NexusBrowser,mediaUrl};
