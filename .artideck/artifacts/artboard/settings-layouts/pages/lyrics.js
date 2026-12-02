const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const mode=document.body.dataset.mode, form=$('#editor'), fields=form.elements;
let sources=['Better Lyrics','LRCLIB','Kugou','Paxsenix','LyricsPlus'].map((name,i)=>({name,id:i,on:i!==4}));
let ordering=false, view='home', parent='home', editing=null, nextId=5;
function panel(id){view=id;for(const el of [$('#home'),$('#management'),form].filter(Boolean))el.hidden=el.id!==id;$('#heading').textContent=id==='editor'?(editing?'编辑 HTTP 来源':'添加 HTTP 来源'):id==='management'?'远端来源':'歌词';$('#back').hidden=id==='home';$('#leading').hidden=id!=='home';$('main').scrollTop=0;}
function node(tag,cls,text){const el=document.createElement(tag);el.className=cls;if(text!==undefined)el.textContent=text;return el;}
function move(src,offset){const pool=mode==='active'?sources.filter(x=>x.on):sources;const target=pool[pool.indexOf(src)+offset];if(!target)return;const a=sources.indexOf(src),b=sources.indexOf(target);[sources[a],sources[b]]=[target,src];draw();}
function draw(){const active=sources.filter(x=>x.on);if($('#shortlist')){$('#shortlist').textContent=$('#automatic').hasAttribute('checked')?(active.length?active.slice(0,2).map(x=>x.name).join(' → ')+(active.length>2?' …':''):'暂无启用的远端来源'):'自动查找已关闭';$('[data-count]').textContent=active.length+' 个已启用';}
  for(const [list,entries] of mode==='active'?[[ $('#enabled'),active],[$('#disabled'),sources.filter(x=>!x.on)]]:[[$('#providers'),sources]]){
    list.replaceChildren();if(!entries.length)list.append(node('p','empty','暂无来源'));
    for(const [index,src] of entries.entries()){
      const row=node('div','provider'+(src.on?'':' off'));const name=node('div','name');
      const title=node(src.custom?'button':'strong','',src.name);if(src.custom){title.onclick=()=>editor(src);title.setAttribute('aria-label','编辑 '+src.name);}name.append(title);if(src.custom)name.append(node('small','','自定义 HTTP · 编辑'));
      row.append(node('span','ordinal',src.on||mode!=='active'?String(index+1).padStart(2,'0'):'—'),name);
      if(ordering&&(mode!=='active'||src.on)){const tools=node('div','tools');for(const [delta,label] of [[-1,'上移'],[1,'下移']]){const b=node('button','',delta<0?'↑':'↓');b.setAttribute('aria-label',label+src.name);b.disabled=!entries[index+delta];b.onclick=()=>move(src,delta);tools.append(b);}row.append(tools);}else{const sw=node('ryugi-ios-switch','');sw.setAttribute('size','sm');sw.setAttribute('aria-label','启用 '+src.name);sw.toggleAttribute('checked',src.on);sw.addEventListener('change',e=>{src.on=e.detail.checked;draw();});row.append(sw);}list.append(row);
    }
  }
  $('[data-order]').textContent=ordering?'完成':'调整顺序';}
function editor(src){parent=view;editing=src;form.reset();fields.name.value=src?.name??'';fields.url.value=src?.url??'';fields.type.value=src?.type??'text';fields.path.value=src?.path??'';fields.headers.value=src?.headers??'{}';$('#pathfield').hidden=fields.type.value!=='json';$('.error').textContent='';$('#delete').hidden=!src;panel('editor');}
$('[data-order]').onclick=()=>{ordering=!ordering;draw();};$('#automatic').addEventListener('change',draw);
$('[data-add]').onclick=()=>editor(null);if($('[data-manage]'))$('[data-manage]').onclick=()=>panel('management');
$('#back').onclick=()=>{if(view==='editor')panel(parent);else{ordering=false;draw();panel('home');}};
fields.type.onchange=()=>$('#pathfield').hidden=fields.type.value!=='json';
form.onsubmit=e=>{e.preventDefault();const name=fields.name.value.trim(),url=fields.url.value.trim();let headers;
 try{if(!name)throw Error('请输入来源名称');if(!/^https?:$/.test(URL.parse(url.replace(/\{[^}]+\}/g,'value'))?.protocol??''))throw Error('请输入 HTTP 或 HTTPS 地址');try{headers=JSON.parse(fields.headers.value);}catch{throw Error('Headers 需要填写 JSON 对象');}if(!headers||Array.isArray(headers)||typeof headers!=='object'||Object.values(headers).some(v=>typeof v!=='string'))throw Error('Headers 的每个值都应为字符串');}catch(err){$('.error').textContent=err.message;return;}
 const src=editing??{id:nextId++,custom:true,on:true};Object.assign(src,{name,url,type:fields.type.value,path:fields.path.value,headers:JSON.stringify(headers)});if(!editing)sources.push(src);draw();panel(parent);};
$('#delete').onclick=()=>{$('#delete-name').textContent=editing.name;$('dialog').showModal();};$('#cancel').onclick=()=>$('dialog').close();$('#confirm').onclick=()=>{sources=sources.filter(x=>x!==editing);$('dialog').close();draw();panel(parent);};draw();
