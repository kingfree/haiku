const detailLayout = window.ryugiProps?.detailLayout ?? 'mix';
const descriptions = {
  '喜欢「二次元」': '从悠长的片尾曲，到想跟着唱的副歌。',
  '夜间歌单': '从人声到晚风，把这几首留给回家路上的最后一站。',
  '华语精选': '熟悉的旋律，换个顺序再听一次。'
};

const detailDirections = ['fade','mix','press'];
function saveDetailTracks(tracks) {
  openSheet(tracks.length===1 ? '添加到本地歌单' : '将全部歌曲存入本地歌单');
  for (const list of collections) {
    const missing = tracks.filter(track=>!list.tracks.some(t=>t.index===track.index && t.provider===track.provider));
    const add = button('detail-destination', '', () => { list.tracks.push(...missing);sheet.close();render(); });
    add.append(coverMix(list.tracks),node('span','',list.title),node('small','',missing.length?'＋':'已添加'));
    add.disabled = !missing.length;
    sheetBody.append(add);
  }
}

async function tintFromCover(art, page) {
  const swatch = document.createElement('canvas');
  swatch.width = swatch.height = 32;
  const ctx = swatch.getContext('2d');
  const images = [...art.querySelectorAll('img')];
  if (!images.length) return;
  const side = images.length === 4 ? 16 : 32;
  await Promise.all(images.map(async (img,i) => {
    await img.decode();
    ctx.drawImage(img,(i%2)*side,Math.floor(i/2)*side,side,side);
  }));
  if (!page.isConnected) return;
  const pixels=ctx.getImageData(0,0,32,32).data;
  const bins=new Map();
  for(let i=0;i<pixels.length;i+=4){
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
    const hi=Math.max(r,g,b),lo=Math.min(r,g,b),chroma=hi-lo;
    const weight=(0.06+chroma/100)*(0.2+Math.min(hi,255-lo)/255)*pixels[i+3]/255;
    const hue=chroma===0?0:hi===r?(g-b)/chroma:hi===g?2+(b-r)/chroma:4+(r-g)/chroma;
    const key=chroma<20?'gray':Math.round((hue+6)*2)%12;
    if(!bins.has(key))bins.set(key,{weight:0,r:0,g:0,b:0});
    const bin=bins.get(key);bin.weight+=weight;bin.r+=r*weight;bin.g+=g*weight;bin.b+=b*weight;
  }
  const best=[...bins.values()].sort((a,b)=>b.weight-a.weight)[0];
  const rgb=[best.r,best.g,best.b].map(x=>Math.round(x/best.weight));
  page.closest('ryugi-ios-shell').style.setProperty('--pd-sample',`rgb(${rgb.join(' ')})`);
}

// Measure the actual heading so Chinese, Latin and emoji titles share the same height budget.
class PlaylistTitle extends HTMLElement {
  connectedCallback() {
    this.observeWidth = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === this.lastWidth || !entry.contentRect.width) return;
      this.lastWidth = entry.contentRect.width;
      this.fit();
    });
    this.observeWidth.observe(this);
  }
  disconnectedCallback() { this.observeWidth.disconnect(); }
  fit() {
    const heading = this.querySelector('h1'), label = heading.firstChild;
    const fullTitle = heading.title;
    label.textContent = fullTitle;
    heading.style.removeProperty('font-size');
    const maximum = parseFloat(getComputedStyle(heading).fontSize);
    const fits = lines => heading.scrollHeight <= Math.ceil(parseFloat(getComputedStyle(heading).lineHeight) * lines);
    for (let size = maximum; size >= 22; size -= 1) {
      heading.style.fontSize = `${size}px`;
      if (fits(1)) return;
    }
    if (fits(2)) return;
    const characters = [...new Intl.Segmenter(undefined, {granularity:'grapheme'}).segment(fullTitle)].map(s => s.segment);
    let low = 0, high = characters.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      label.textContent = characters.slice(0, middle).join('') + '…';
      if (fits(2)) low = middle; else high = middle - 1;
    }
    label.textContent = characters.slice(0, low).join('') + '…';
  }
}
customElements.define('playlist-title', PlaylistTitle);

const likedTracks = new Set();
const downloadQueue = new Set();
const trackIdentity = t => JSON.stringify([t.provider,t.index]);
let toastTimer;
function actionFeedback(message) {
  let toast = $('.pd-feedback');
  if (!toast) { toast=node('div','pd-feedback');toast.setAttribute('role','status');$('.screen').append(toast); }
  toast.textContent=message;toast.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,1500);
}
function actionIcon(name) {
  const icon=node('span','pd-icon');icon.setAttribute('aria-hidden','true');
  icon.style.setProperty('--glyph',`url("media/actions/${name}.svg")`);return icon;
}
function likeControl(track,withLabel=false) {
  const key=trackIdentity(track), name=trackInfo(track).name;
  const b=button(withLabel?'pd-shortcut':'pd-icon-button','',()=>{
    if(likedTracks.has(key)) likedTracks.delete(key); else likedTracks.add(key);
    for(const control of all('[data-like-key]')) if(control.dataset.likeKey===key) control.updateLike();
  });
  b.dataset.likeKey=key;
  b.updateLike=()=>{
    const liked=likedTracks.has(key),label=liked?'取消喜欢':'喜欢';
    b.replaceChildren(actionIcon(liked?'heart-filled':'heart'));
    if(withLabel)b.append(node('span','',label));
    b.setAttribute('aria-label',label+'《'+name+'》');b.setAttribute('aria-pressed',String(liked));
  };
  b.updateLike();return b;
}
function trackMenu(track) {
  const info=trackInfo(track),key=trackIdentity(track);
  openSheet(info.name);sheet.classList.add('pd-action-sheet');
  const top=node('div','pd-sheet-track'),text=node('div','');
  text.append(node('strong','',info.name),node('small','',`${info.by} · ${track.provider}`));
  top.append(image(info.cover),text);
  const close=button('pd-icon-button','',()=>sheet.close());close.setAttribute('aria-label','关闭歌曲菜单');close.append(actionIcon('xmark'));top.append(close);
  const actions=node('div','pd-shortcuts');
  function shortcut(icon,label,fn){const b=button('pd-shortcut','',fn);b.append(actionIcon(icon),node('span','',label));return b;}
  actions.append(shortcut('skip-next','下一首播放',()=>{queueItems.splice(cursor+1,0,track);sheet.close();actionFeedback('将于下一首播放');}),likeControl(track,true),shortcut('plus','加入歌单',()=>saveDetailTracks([track])));
  const queued=downloadQueue.has(key);
  const download=button('pd-menu-line','',()=>{downloadQueue.add(key);sheet.close();actionFeedback('已加入下载队列');});
  download.disabled=queued;download.append(actionIcon('download'),node('span','',queued?'已加入下载队列':'加入下载队列'));
  const queue=button('pd-menu-line','',()=>$('#queue').click());queue.append(actionIcon('playlist'),node('span','','查看当前播放队列'));
  sheetBody.append(top,actions,download,queue);
}
function trackControls(track) {
  const name=trackInfo(track).name;
  const append=button('pd-icon-button','',()=>{queueItems.push(track);actionFeedback('已添加到播放队列末尾');});
  append.append(actionIcon('queue-add'));append.setAttribute('aria-label',`将《${name}》添加到当前播放列表`);
  const menu=button('pd-icon-button','',()=>trackMenu(track));menu.append(actionIcon('more-horiz'));menu.setAttribute('aria-label',`《${name}》更多操作`);menu.setAttribute('aria-haspopup','dialog');
  return [append,likeControl(track),menu];
}

function showPlaylistDetail(title, tracks, makeCover, provider, localList) {
  enter(title, host => {
    const page = node('article', `playlist-detail pd-${detailLayout}`);
    const header = node('div', 'pd-header');
    const art = node('div', 'pd-art');
    art.append(makeCover());
    const redesigned = detailDirections.includes(detailLayout);
    if (redesigned) page.classList.add('pd-rework');
    const copy = node('div', 'pd-copy');
    const origin = node('span', 'pd-origin');
    if (!localList) origin.append(image(sourceIcons[provider]));
    const sourceCount = new Set(tracks.map(t => t.provider)).size;
    origin.append(localList ? `本地歌单${sourceCount ? ` · ${sourceCount} 个来源` : ''}` : provider);
    const titleBox = document.createElement('playlist-title');
    const heading = node('h1','');
    heading.title = title;
    heading.setAttribute('aria-label',`${title}，${tracks.length} 首`);
    heading.append(document.createTextNode(title),document.createTextNode('\u2060'),node('small','pd-count',`${tracks.length} 首`));
    titleBox.append(heading);
    copy.append(origin,titleBox);
    if (!localList && descriptions[title]) copy.append(node('p','pd-description',descriptions[title]));
    header.append(art,copy);
    const actions = node('div','pd-actions');
    const playAll = button('pd-play','',()=>startQueue(tracks,0));
    playAll.append($('#home .hplay svg').cloneNode(true),node('span','','播放全部'));
    playAll.disabled = !tracks.length;
    actions.append(playAll);
    if (localList) actions.append(button('pd-add','＋ 添加歌曲',()=>addSongs(localList)));
    else if (redesigned) {
      const save=button('pd-store','',()=>saveDetailTracks(tracks));
      save.append(node('span','pd-store-icon','＋'),node('span','','存入歌单'));
      save.disabled=!tracks.length;actions.append(save);
    }
    const trackList = node('div','pd-tracks');
    tracks.forEach((track,i)=>{
      const info = trackInfo(track);
      const row = node('div','pd-track');
      const play = button('pd-song','',()=>startQueue(tracks,i));
      play.setAttribute('aria-label',`播放${info.name}`);
      play.dataset.detailIndex = track.index; play.dataset.provider = track.provider;
      const text = node('span','pd-track-text');
      text.append(node('strong','',info.name),node('small','',localList ? `${info.by} · ${track.provider}` : info.by));
      play.append((redesigned||detailLayout==='catalog') ? node('span','pd-number',String(i+1).padStart(2,'0')) : image(info.cover),text);
      row.append(play,...trackControls(track));trackList.append(row);
    });
    if (!tracks.length) trackList.append(node('p','pd-empty','还没有歌曲，可以从不同音乐来源添加。'));
    if(redesigned) { header.append(actions);page.append(header,trackList); }
    else page.append(header,actions,trackList);
    host.append(page);
    if(detailLayout==='mix'){
      const shell=page.closest('ryugi-ios-shell');
      shell.style.removeProperty('--pd-sample');
      tintFromCover(art,page);
    }
    $('#back').setAttribute('aria-label','返回');
  });
}

function openSourcePlaylist(title, indices, provider, cover) {
  showPlaylistDetail(title,indices.map(i=>recording(i,provider)),()=>image(`media/entry${cover}.jpg`),provider);
}

$('main').addEventListener('scroll',()=>{
  const title = document.querySelector('#subcontent:not([hidden]) .pd-mix h1');
  const collapsed = title ? title.getBoundingClientRect().bottom <= $('#sub').getBoundingClientRect().bottom : $('main').scrollTop > 48;
  $('#sub').classList.toggle('pd-scrolled', collapsed);
},{passive:true});

if (window.ryugiProps?.detailLayout) {
  const [title,,cover,indices] = lists[window.ryugiProps.playlistIndex ?? (detailDirections.includes(detailLayout)?1:0)];
  const previewTitle = window.ryugiProps.previewTitle ?? title;
  if (previewTitle !== title) descriptions[previewTitle] = descriptions[title];
  openSourcePlaylist(previewTitle,indices,source,cover);
  if(window.ryugiProps.trackMenu)trackMenu(recording(indices[0],source));
}
