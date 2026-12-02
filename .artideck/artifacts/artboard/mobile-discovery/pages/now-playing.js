const ferryLyrics = [[0,'月亮还停在渡口'],[18,'船绳松开了黄昏'],[34,'风从柳梢轻轻走'],[50,'你把晚霞拨成弦'],[68,'一声落在水中央'],[88,'我听见远岸的灯'],[111,'在浪里慢慢摇晃'],[140,'等桨声走过长堤'],[169,'把最后一盏灯留给江面'],[197,'天亮前，再唱一遍']];
const playerView = window.ryugiProps?.playerView;
const player = node('div','np'); player.hidden=true; $('.screen').append(player);
player.innerHTML = `<div class="np-header"><button class="np-dismiss" aria-label="收起播放器"></button><div class="np-tabs" role="tablist" aria-label="播放视图"><button role="tab" aria-controls="np-art">封面</button><button role="tab" aria-controls="np-verse">歌词</button></div><button class="np-menu" aria-label="歌曲更多操作"></button></div><div class="np-pages"><div class="np-pane np-cover" role="tabpanel" aria-label="封面" id="np-art"><img alt=""></div><div id="np-verse" class="np-pane np-lyrics" role="tabpanel" aria-label="歌词"><div class="np-lines"></div></div></div><div class="np-deck"><div class="np-info"><div><h1></h1><p></p></div><div class="np-like"></div></div><input class="np-seek" type="range" min="0" step="1" aria-label="播放进度"><div class="np-times"><span></span><span></span></div><div class="np-controls"><button class="np-mode"></button><button class="np-prev" aria-label="上一首"></button><button class="np-toggle"></button><button class="np-next" aria-label="下一首"></button><button class="np-queue" aria-label="播放队列"></button></div></div>`;
const np = selector => player.querySelector(selector);
const tabs = [...player.querySelectorAll('[role=tab]')];
const pager=np('.np-pages'), seek=np('.np-seek');
const modes=[['顺序播放','harmonyos-order-play'],['单曲循环','harmonyos-repeat-1'],['随机播放','harmonyos-shuffle']];
let mode=0, position=0, duration=218, currentKey='', activeLine=-1, times=[];
let previousMoment=performance.now(), visiblePage=0, demoActive=!playerView;
function activateDemo(){if(!demoActive){previousMoment=performance.now();demoActive=true;}}
player.addEventListener('pointerdown',activateDemo);player.addEventListener('click',activateDemo);player.addEventListener('keydown',activateDemo);
function isolatePlayer(open){for(const sibling of player.parentElement.children)if(sibling!==player&&sibling.tagName!=='DIALOG')sibling.inert=open;}
function markView(index) {
  visiblePage=index;player.classList.toggle('show-lyrics',index===1);
  tabs.forEach((b,i)=>{b.setAttribute('aria-selected',String(i===index));});
}
function showView(index,smooth=true){
  markView(index);pager.style.setProperty('--page-offset',index?'-100%':'0%');
  pager.style.setProperty('--page-speed',smooth?'210ms':'0ms');
  pager.querySelectorAll('.np-pane').forEach((pane,i)=>{pane.inert=i!==index;});
}
tabs.forEach((b,i)=>{b.onclick=()=>showView(i);b.onkeydown=e=>{if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();tabs[1-i].focus();showView(1-i);}};});
let drag=null,suppressClick=false;
pager.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,page:visiblePage,horizontal:false};};
pager.onpointermove=e=>{
  if(!drag)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(!drag.horizontal){
    if(Math.abs(dx)<8)return;
    if(Math.abs(dy)>Math.abs(dx)){drag=null;return;}
    drag.horizontal=true;pager.setPointerCapture(e.pointerId);
  }
  pager.style.setProperty('--page-speed','0ms');
  pager.style.setProperty('--page-offset',`${Math.min(0,Math.max(-100,-100*drag.page+100*dx/pager.clientWidth))}%`);
};
pager.onpointerup=e=>{if(!drag)return;if(drag.horizontal){const dx=e.clientX-drag.x;showView(Math.abs(dx)>36?(dx<0?1:0):drag.page);suppressClick=true;setTimeout(()=>suppressClick=false,0);}drag=null;};
pager.onpointercancel=()=>{if(drag)showView(drag.page);drag=null;};
pager.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopPropagation();}},true);
np('.np-dismiss').append(actionIcon('nav-arrow-down'));np('.np-menu').append(actionIcon('more-horiz'));
np('.np-prev').append(actionIcon('skip-prev-solid'));np('.np-next').append(actionIcon('skip-next-solid'));np('.np-queue').append(actionIcon('playlist'));
np('.np-mode').onclick=()=>{mode=(mode+1)%modes.length;paintMode();};
function paintMode(){np('.np-mode').replaceChildren(actionIcon(modes[mode][1]));np('.np-mode').setAttribute('aria-label',`播放模式：${modes[mode][0]}`);}
paintMode();np('.np-menu').onclick=()=>trackMenu(queueItems[cursor]);np('.np-queue').onclick=openQueueDrawer;
np('.np-toggle').onclick=()=>$('#transport').click();
function stepTrack(direction){const count=queueItems.length;const offset=mode===2&&count>1?1+Math.floor(Math.random()*(count-1)):direction;position=0;startQueue(queueItems,(cursor+offset+count)%count);}
np('.np-prev').onclick=()=>stepTrack(-1);np('.np-next').onclick=()=>stepTrack(1);
function timeText(s){return `${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;}
function drawTime(){
 $('#transport').style.setProperty('--played',`${position/duration*100}%`);
 if(player.hidden)return;
 seek.value=Math.floor(position);seek.style.setProperty('--played',`${position/duration*100}%`);seek.setAttribute('aria-valuetext',timeText(position));
 np('.np-times span').textContent=timeText(position);np('.np-times span:last-child').textContent=timeText(duration);
 const index=times.findLastIndex(([time])=>time<=position);
 if(index!==activeLine){activeLine=index;const rows=np('.np-lines').children;for(let i=0;i<rows.length;i++)rows[i].classList.toggle('current',i===index);
 if(index>=0){const host=np('.np-lyrics');host.scrollTo({top:rows[index].offsetTop-host.clientHeight*.43,behavior:'instant'});}}
}
seek.oninput=()=>{position=Number(seek.value);drawTime();};
function paintFullPlayer(event){
 const track=queueItems[cursor], info=trackInfo(track), key=JSON.stringify([info.provider,info.name,info.cover]);
 if(event?.detail?.restart || key!==currentKey){position=0;previousMoment=performance.now();}
 if(key!==currentKey){
   currentKey=key;duration=track.index===8?218:205;seek.max=duration;
   times=track.index===8?ferryLyrics:[];activeLine=-2;
   np('.np-cover img').src=info.cover;np('.np-cover img').alt=info.name+'封面';
   player.style.setProperty('--np-art',`url("${info.cover}")`);
   if(!player.hidden)tintFromCover(np('.np-cover'),player);
   np('h1').textContent=info.name;np('.np-info p').textContent=info.by;
   np('.np-like').replaceChildren(likeControl(track));
   np('.np-lines').replaceChildren();for(const [time,line] of times){const b=button('',line,()=>{position=time;drawTime();});np('.np-lines').append(b);}
   if(!times.length)np('.np-lines').append(node('p','np-empty','暂无歌词'));
 }
 np('.np-toggle').replaceChildren(actionIcon(paused?'play-solid':'pause-solid'));np('.np-toggle').setAttribute('aria-label',paused?'播放':'暂停');drawTime();
}
function openFullPlayer(view=0){player.hidden=false;isolatePlayer(true);paintFullPlayer();tintFromCover(np('.np-cover'),player);showView(view,false);}
function closeFullPlayer(){player.hidden=true;isolatePlayer(false);$('#now-track').focus();}
setInterval(()=>{
 const now=performance.now(),elapsed=(now-previousMoment)/1000;previousMoment=now;
 if(paused || !demoActive)return;
 position+=elapsed;
 if(position>=duration){position=0;if(mode!==1)stepTrack(1);}
 drawTime();
},500);
np('.np-dismiss').onclick=closeFullPlayer;$('#now-track').onclick=()=>openFullPlayer();
document.addEventListener('player-change',paintFullPlayer);
player.addEventListener('keydown',e=>{if(e.key==='Escape'&&!sheet.open)closeFullPlayer();});
if(playerView){data.songs.push(['晚渡','南岸弦乐集']);startQueue([recording(8),...collections[0].tracks],0);openFullPlayer(playerView==='lyrics'?1:0);position=52;drawTime();}

if(!playerView){paintFullPlayer();position=52;drawTime();}
if(window.ryugiProps?.queueOpen)openQueueDrawer();
