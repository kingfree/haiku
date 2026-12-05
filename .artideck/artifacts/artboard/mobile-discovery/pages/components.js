const $ = s => document.querySelector(s);
const all = s => [...document.querySelectorAll(s)];
const songs = [ ['晚渡','南岸弦乐集',8], ['人间烟火','程响',0], ['星河叹','黄龄',3] ];
let current=0, paused=false, liked=false, queue=[0,1,2], library=['下班路上'], saved=new Set();
let sheet='queue';
function symbol(name){return `<i data-icon="${name}" aria-hidden="true"></i>`;}
function icons(){all('[data-icon]').forEach(i=>i.style.setProperty('--icon',`url(media/actions/${i.dataset.icon}.svg)`));}
function feedback(message){$('#feedback').textContent=message;}
function select(group,target){[...group.querySelectorAll('button')].forEach(b=>b.setAttribute('aria-pressed',String(b===target)));}
function displayTime(){const v=Number($('#seek').value);$('#time').textContent=`${Math.floor(v/60)}:${String(v%60).padStart(2,'0')}`;const percent=`${100*v/218}%`;$('#seek').style.setProperty('--fill',percent);$('.minibar .play-progress').style.setProperty('--played',percent);}
function updatePlayer(){const [name,artist,id]=songs[current];all('.mini-title').forEach(t=>t.textContent=name);$('#mini-by').textContent=$('.player-card>small').textContent=artist;$('#mini-cover').src=`media/track${id}.jpg`;$('.player-card').style.backgroundImage=`linear-gradient(0deg,var(--cover-ink),transparent 94%),url(media/track${id}.jpg)`;all('[data-action=toggle]').forEach(b=>{b.innerHTML=symbol(paused?'play-solid':'pause-solid');b.setAttribute('aria-label',paused?'播放':'暂停');});displayTime();icons();}
function play(index){current=index;paused=false;$('#seek').value=0;updatePlayer();if(sheet==='queue')drawer('queue');}
function option(label,fn){const b=document.createElement('button');b.className='rowopt';b.textContent=label;b.onclick=fn;return b;}
function drawer(type){sheet=type;const host=$('#drawer');all('.sheet-tabs button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.sheet===type)));const titles={queue:'播放队列',menu:'晚渡',confirm:'删除歌单？',source:'音乐来源',quality:'播放音质',save:'加入本地歌单',manage:'管理本地歌单',album:'夜间歌单',local:'下班路上'};host.innerHTML=`<div class="drawer-head"><strong>${titles[type]}</strong>${type==='queue'?`<small>${queue.length} 首</small>`:''}</div>`;
 if(type==='queue'||type==='album'||type==='local'){
   const items=type==='queue'?queue:type==='album'?[1,2,0]:[0,1];items.forEach((id,i)=>{const b=document.createElement('button'),[name,by,cover]=songs[id];b.className='qrow';const active=id===current&&items.indexOf(id)===i;b.setAttribute('aria-current',String(active));b.innerHTML=`<img src="media/track${cover}.jpg" alt=""><span><strong>${name}</strong><small>${by}</small></span>${active?symbol(paused?'pause-solid':'queue-playing'):''}`;b.onclick=()=>{play(id);drawer(type);};host.append(b);});
 }else if(type==='menu'){host.insertAdjacentHTML('beforeend',`<div class="actions"><button data-action="playnext">${symbol('skip-next')}下一首播放</button><button data-action="like" aria-pressed="${liked}">${symbol(liked?'heart-filled':'heart')}${liked?'取消喜欢':'喜欢'}</button><button data-action="save">${symbol('plus')}加入歌单</button></div>`);
 }else if(type==='confirm'){host.insertAdjacentHTML('beforeend','<p>删除本地歌单后，歌曲仍保留在音乐来源中。</p><button class="pill danger" data-action="delete">删除歌单</button><button class="pill secondary" data-sheet="queue">取消</button>');}
 else if(type==='manage'){library.forEach(name=>host.append(option(name,()=>{ $('#name').value=name;$('#name').focus();feedback(`已选择「${name}」`);})));}
 else{const names={source:['酷狗音乐','Subsonic'],quality:['标准','高品质','无损'],save:library};names[type].forEach(name=>host.append(option(name,()=>{if(type==='quality')$('#quality').textContent=name+' ›';if(type==='source'){const img=$('#source img');img.src='media/'+(name==='Subsonic'?'subsonic':'kugou')+'.png';img.alt=name;}if(type==='save')saved.add(name);feedback(type==='save'?`已加入「${name}」`: `已选择${name}`);drawer('queue');})));}icons();}
function goSheet(type){drawer(type);$('#drawer').scrollIntoView({block:'nearest'});}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.mode){document.body.dataset.appearance=b.dataset.mode;select($('.modes'),b);return;}if(b.dataset.sheet){drawer(b.dataset.sheet);return;}if(b.closest('#tabs')){select($('#tabs'),b);$('#toolbar-title').textContent=b.textContent;return;}if(b.closest('#history')){$('#query').value=b.textContent;$('#query').focus();return;}if(b.closest('.setting-seg')){select($('.setting-seg'),b);return;}if(b.getAttribute('role')==='switch'){b.setAttribute('aria-checked',String(b.getAttribute('aria-checked')!=='true'));return;}
 if(b.dataset.song){play(0);return;}const action=b.dataset.action;if(['queue','menu','quality','confirm','save','album','local'].includes(action)){goSheet(action);return;}
 if(action==='like'){liked=!liked;const heart=$('.track [data-action=like]');heart.innerHTML=symbol(liked?'heart-filled':'heart');heart.setAttribute('aria-pressed',String(liked));heart.setAttribute('aria-label',(liked?'取消喜欢':'喜欢')+'晚渡');if(sheet==='menu')drawer('menu');icons();}
 if(action==='toggle'){paused=!paused;updatePlayer();if(sheet==='queue')drawer('queue');}if(action==='next'||action==='prev')play((current+(action==='next'?1:2))%3);
 if(action==='append'||action==='playnext'){if(action==='append')queue.push(0);else queue.splice(queue.indexOf(current)+1,0,0);goSheet('queue');}
 if(action==='create'){const name=$('#name').value.trim();if(!name){$('#name').setAttribute('aria-invalid','true');$('#name').focus();$('#input-hint').textContent='请输入歌单名称';$('#input-hint').classList.add('error');}else{if(!library.includes(name))library.push(name);feedback(`已新建「${name}」`);$('#input-hint').textContent='已创建';}}
 if(action==='cancel'){$('#name').value='';$('#name').dispatchEvent(new Event('input'));}if(action==='delete'){const name=library.pop();feedback(name?`已删除示例歌单「${name}」`:'暂无可删除的示例歌单');drawer('queue');}if(action==='manage'){goSheet('manage');}if(action==='settings')$('#settings-panel button').focus();});
$('#source').onclick=()=>goSheet('source');$('#back').onclick=()=>$('#tabs button').click();$('#gain').oninput=e=>{const n=Number(e.target.value);$('output').textContent=`${n>0?'+':''}${n} dB`;e.target.style.setProperty('--fill',`${(n+12)/24*100}%`);};$('#seek').oninput=displayTime;$('#name').oninput=()=>{$('#name').removeAttribute('aria-invalid');$('#input-hint').textContent='最多 36 个字符';$('#input-hint').classList.remove('error');};$('#query').onkeydown=e=>{if(e.key==='Enter'&&e.target.value.trim())feedback(`搜索「${e.target.value.trim()}」`);};drawer('queue');icons();

$('#retry').onclick=()=>{const status=$('.failed');status.textContent='加载中…';$('#retry').disabled=true;setTimeout(()=>{status.textContent='已重新加载';$('#retry').disabled=false;},450);};
async function applyArtworkTone(){const img=$('#mini-cover'),source=img.src;await img.decode();if(img.src!==source)return;const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,1,1);const [r,g,b]=ctx.getImageData(0,0,1,1).data;const seed=`rgb(${r} ${g} ${b})`;document.body.style.setProperty('--cover-ink',`color-mix(in srgb,${seed} 65%,#171718)`);document.body.style.setProperty('--cover-accent', document.body.dataset.appearance==='dark'?`color-mix(in srgb,${seed} 45%,white)`:`color-mix(in srgb,${seed} 75%,#201411)`);}
$('#mini-cover').addEventListener('load',applyArtworkTone);$('.modes').addEventListener('click',()=>queueMicrotask(applyArtworkTone));applyArtworkTone();

displayTime();
setInterval(()=>{
  if(paused)return;
  const slider=$('#seek');
  if(Number(slider.value)>=Number(slider.max)){play((current+1)%songs.length);return;}
  slider.value=Number(slider.value)+1;displayTime();
},1000);
