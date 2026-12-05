const $=sel=>document.querySelector(sel), all=sel=>[...document.querySelectorAll(sel)];
const pref=key=>$(`[data-key="${key}"]`).value;
const state={folder:'',naming:'{artist} - {title}'};
const dir=()=>state.folder?'Downloads/'+state.folder:'Downloads';
function preview(){
  if(!$('#files'))return;
  const sample={artist:'海岸线',title:'夜航',album:'潮汐',index:'1'};
  const layout={'平铺':'','艺术家':'海岸线','艺术家 / 专辑':'海岸线 / 潮汐','歌单':'夜间歌单','来源':'示例来源'}[pref('layout')];
  $('#preview-path').textContent=dir()+(layout?' / '+layout:'');
  const stem=state.naming.replace(/\{(artist|title|album|index)\}/g,(_,k)=>sample[k]).replace(/[\\/:*?"<>|]/g,'_').trim()||'未命名';
  const names=[stem+'.flac'],embedded=[];
  for(const [key,title,ext] of [['cover','封面','jpg'],['lyrics','歌词','lrc']]){
    const value=pref(key);if(value.includes('独立文件'))names.push(`${stem}.${ext}`);if(value.includes('嵌入'))embedded.push(title);
  }
  $('#files').replaceChildren(...names.map(name=>{const li=document.createElement('li');li.textContent=name;return li;}));
  $('#embedded').textContent=embedded.length?'音频内嵌'+embedded.join('和'):'';
}
all('select').forEach(s=>s.onchange=preview);
all('[data-quality]').forEach(btn=>btn.onclick=()=>all('[data-quality]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn))));
let key,proposed;
const modal=$('dialog'),draft=$('#draft');
all('[data-edit]').forEach(btn=>btn.onclick=()=>{
  key=btn.dataset.edit;const folder=key==='folder';$('#entry').hidden=false;$('#migration').hidden=true;$('#error').textContent='';$('#dialog-title').textContent=folder?'选择下载目录':'文件名模板';$('#input-label').textContent=folder?'子目录':'模板';draft.value=state[key];$('#vars').hidden=folder;$('#help').textContent=folder?'保存在 Haiku 的 Downloads 内。留空使用默认目录。':'';$('#commit').textContent=folder?'使用此目录':'保存模板';modal.showModal();draft.focus();
});
all('[data-var]').forEach(b=>b.onclick=()=>{draft.setRangeText(b.dataset.var,draft.selectionStart,draft.selectionEnd,'end');draft.focus();});
function save(value){state[key]=value;$(`[data-value="${key}"]`).textContent=key==='folder'?dir():value;preview();modal.close();}
$('#entry').onsubmit=e=>{e.preventDefault();if(key==='naming'){save(draft.value);return;}proposed=draft.value.trim();if(/[\/\\\x00-\x1f]/.test(proposed)||['.','..'].includes(proposed)){$('#error').textContent='请输入单个子目录名称。';return;}$('#dialog-title').textContent='更换下载目录';$('#entry').hidden=true;$('#migration').hidden=false;$('#location').textContent='新下载位置：Downloads'+(proposed?'/'+proposed:'');};
all('[data-dir-choice]').forEach(b=>b.onclick=()=>save(proposed));$('#cancel').onclick=()=>modal.close();preview();
