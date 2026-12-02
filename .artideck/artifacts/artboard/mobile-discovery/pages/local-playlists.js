// Each saved track keeps its provider independently of the active search plugin.
const localSources=['酷狗音乐','Subsonic'];
const recording=(index,provider=localSources[0])=>({index,provider});
const catalog=data.songs.map((_,i)=>recording(i,i%2?localSources[1]:localSources[0]));
const collections=[
  {title:'下班路上',tracks:[catalog[0],catalog[3],catalog[1],catalog[4]]},
  {title:'夜里听',tracks:[catalog[2],catalog[5],catalog[7]]},
  {title:'周末散步',tracks:[catalog[6],catalog[4]]}
];
let queueItems=[...collections[0].tracks],cursor=0;
const sheet=$('#library-sheet'),sheetBody=$('#library-body');
function openSheet(title){sheet.classList.remove('pd-action-sheet','queue-drawer');$('#library-title').textContent=title;sheetBody.replaceChildren();if(!sheet.open)sheet.showModal();}
$('#library-close').onclick=()=>sheet.close();
function image(path){const img=node('img','');img.src=path;img.alt='';return img;}
function coverMix(tracks){const mosaic=node('span','mosaic');if(!tracks.length){mosaic.textContent='♫';return mosaic;}const count=tracks.length>=4?4:1;for(const t of tracks.slice(0,count))mosaic.append(image(`media/track${t.index}.jpg`));mosaic.classList.toggle('collage',count===4);return mosaic;}
function drawCollections(host){const top=node('div','local-heading');top.append(node('h2','','我的歌单'),button('new-list','＋ 新建歌单',newCollection));host.append(top);for(const list of collections){const count=new Set(list.tracks.map(t=>t.provider)).size;
const metadata=`${list.tracks.length} 首`+(count>1?` · ${count} 个来源`:'');
if(rowStyle){host.append(playlistRow({title:list.title,metadata,cover:coverMix(list.tracks),tracks:list.tracks,tone:'#403d49',open:()=>openCollection(list)}));continue;}
const row=button('local-album','',()=>openCollection(list));const text=node('span','album-copy');text.append(node('strong','',list.title),node('small','',metadata));row.append(coverMix(list.tracks),text,node('span','chevron','›'));host.append(row);}}
function newCollection(){openSheet('新建本地歌单');const form=node('form',''),label=node('label','','歌单名称'),input=node('input','');input.placeholder='输入歌单名称';input.required=true;label.append(input);const submit=node('button','sheet-action','创建歌单');submit.type='submit';submit.disabled=true;input.oninput=()=>submit.disabled=!input.value.trim();form.append(label,submit);form.onsubmit=e=>{e.preventDefault();const list={title:input.value.trim(),tracks:[]};collections.unshift(list);sheet.close();openCollection(list);};sheetBody.append(form);input.focus();}
function songLine(t,fn,aside=''){const [name,artist]=data.songs[t.index];const b=button('library-song','',fn),text=node('span','album-copy');text.append(node('strong','',name),node('small','',`${artist} · ${t.provider}`));b.append(image(`media/track${t.index}.jpg`),text,node('span','indicator',aside));return b;}
function openCollection(list){showPlaylistDetail(list.title,list.tracks,()=>coverMix(list.tracks),'',list);}
function addSongs(list){openSheet('添加歌曲');let selectedSource=source;const filters=node('div','scope'),rows=node('div','');sheetBody.append(filters,rows);function draw(){filters.replaceChildren();rows.replaceChildren();for(const name of localSources){const b=button('',name,()=>{selectedSource=name;draw();});b.setAttribute('aria-pressed',String(name===selectedSource));filters.append(b);}for(const t of catalog.filter(t=>t.provider===selectedSource)){const added=list.tracks.some(v=>v.index===t.index&&v.provider===t.provider);const b=songLine(t,()=>{list.tracks.push(t);render();draw();},added?'已添加':'＋');b.disabled=added;rows.append(b);}}draw();}
function trackInfo(t){if(t.preview)return {...t.preview,provider:t.provider,index:null};const [name,by]=(t.radio?data.entries:data.songs)[t.index];return {name,by,cover:`media/${t.radio?'entry':'track'}${t.index}.jpg`,index:t.radio?null:t.index,provider:t.provider};}
function startQueue(items,i){queueItems=[...items];cursor=i;playing=trackInfo(queueItems[cursor]);paused=false;paintPlayer(true);}
function play(i,radio=false){if(radio){startQueue([{index:i,provider:'酷狗音乐',radio:true},...catalog.slice(0,3)],0);return;}const visible=[...document.querySelectorAll('#subcontent [data-track]')].map(b=>Number(b.dataset.track));const indices=stack.length&&visible.includes(i)?visible:i<6?[0,1,2,3,4,5]:[6,7];startQueue(indices.map(n=>recording(n)),indices.indexOf(i));}
function paintPlayer(restart=false){if(!playing)return;$('.screen').classList.add('playing');$('#mini img').src=playing.cover;$('#mini strong').textContent=playing.name;$('#mini small').textContent=playing.by;$('#transport').innerHTML=paused?data.play:data.pause;$('#transport').setAttribute('aria-label',paused?'继续播放':'暂停');document.dispatchEvent(new CustomEvent('player-change',{detail:{restart}}));for(const b of all('[data-detail-index]'))b.setAttribute('aria-current',String(playing.provider===b.dataset.provider && playing.index===Number(b.dataset.detailIndex)));for(const b of all('[data-track]'))b.classList.toggle('activeTrack',playing.provider==='酷狗音乐'&&Number(b.dataset.track)===playing.index);}
function next(){cursor=(cursor+1)%queueItems.length;playing=trackInfo(queueItems[cursor]);paused=false;paintPlayer(true);}
$('#advance').onclick=next;
function openQueueDrawer() {
  openSheet('播放队列');
  sheet.classList.add('queue-drawer');
  const header=node('div','queue-heading');
  header.append(node('strong','','播放队列'),node('small','',`${queueItems.length} 首`));
  const close=button('queue-close','',()=>sheet.close());
  close.append(actionIcon('xmark'));close.setAttribute('aria-label','收起播放队列');header.append(close);
  const rows=node('div','queue-tracks');
  queueItems.forEach((track,i)=>{
    const info=trackInfo(track),row=button('queue-track','',()=>{cursor=i;playing=info;paused=false;paintPlayer(true);sheet.close();});
    const text=node('span','album-copy');text.append(node('strong','',info.name),node('small','',`${info.by} · ${info.provider}`));
    const indicator=node('span','queue-current');indicator.setAttribute('role','img');
    row.append(image(info.cover),text,indicator);rows.append(row);
  });
  sheetBody.append(header,rows);markQueueCursor();
  rows.children[cursor]?.scrollIntoView({block:'nearest'});
  let startY;
  header.onpointerdown=e=>{if(e.target.closest('button'))return;startY=e.clientY;header.setPointerCapture(e.pointerId);};
  header.onpointerup=e=>{if(e.clientY-startY>40)sheet.close();startY=undefined;};
  header.onpointercancel=()=>{startY=undefined;};
  close.focus({preventScroll:true});
}
function markQueueCursor(){
  if(!sheet.open||!sheet.classList.contains('queue-drawer'))return;
  [...sheetBody.querySelectorAll('.queue-track')].forEach((row,i)=>{
    const current=i===cursor, indicator=row.querySelector('.queue-current');
    row.setAttribute('aria-current',String(current));
    indicator.hidden=!current;
    if(current){
      indicator.setAttribute('aria-label',paused?'已暂停':'正在播放');
      indicator.replaceChildren(actionIcon(paused?'pause-solid':'queue-playing'));
    }
  });
}
document.addEventListener('player-change',markQueueCursor);
sheet.addEventListener('click',e=>{
  if(!sheet.classList.contains('queue-drawer')||e.target!==sheet)return;
  if(e.clientY<sheet.getBoundingClientRect().top)sheet.close();
});
$('#queue').onclick=openQueueDrawer;
$('#now-track').onclick=()=>{openSheet('正在播放');const t=playing;const info=node('div','playing-sheet');info.append(image(t.cover),node('strong','',t.name),node('small','',`${t.by} · ${t.provider}`));sheetBody.append(info);};
playing=trackInfo(queueItems[cursor]);render();
const restored=new URLSearchParams(location.hash.slice(1));if(restored.get('menu')==='settings'){active=ids.includes(restored.get('tab'))?restored.get('tab'):active;if(restored.get('source')==='Subsonic')document.querySelector('[data-source="Subsonic"]').click();render();settings();}
