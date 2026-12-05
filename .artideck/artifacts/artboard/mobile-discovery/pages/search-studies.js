const searchLayout = window.ryugiProps?.searchLayout ?? 'compact';
const combinedSearch = searchLayout === 'compact';
let recentWords = ['星', '程响', '喜欢「二次元」', '芒种', '春泥', '华语精选'];
const searchKindsBySource = { '酷狗音乐': ['曲目', '专辑', '歌手', '歌单'], Subsonic: ['曲目', '专辑', '歌手'] };

const sourceIcons = { '酷狗音乐': 'media/kugou.png', Subsonic: 'media/subsonic.png' };
function openSearchStudy(initialQuery = '', focusField = true, initialSource = '') {
  let query = initialQuery, draft = query, kind = '曲目', editing = false;
  let onlySource = initialSource, overviewScroll = 0;
  enter('搜索', host => {
    const page = node('div', `search-study ${searchLayout}`);
    const bar = node('form', 'query-bar');
    const backButton = button('query-back', '', () => onlySource ? setScope('') : back());
    backButton.type = 'button';
    backButton.innerHTML = $('#back').innerHTML;
    backButton.setAttribute('aria-label', '返回首页');
    const pill = node('div', 'query-pill');
    const input = node('input', '');
    input.type = 'search'; input.enterKeyHint = 'search'; input.autocomplete = 'off';
    input.placeholder = '搜索歌曲、歌手、歌单'; input.value = draft;
    input.setAttribute('aria-label', input.placeholder);
    const clear = button('query-clear', '×', () => { input.value = ''; input.oninput(); input.focus(); });
    clear.setAttribute('aria-label', '清除搜索词'); clear.type = 'button';
    const provider = button('query-source', '', () => {
      if (!combinedSearch) { $('#sources').click(); return; }
      openSheet('搜索范围');
      for (const name of ['', ...localSources]) {
        const pick = button('search-scope-option', '', () => {sheet.close();setScope(name);});
        if(name) pick.append(image(sourceIcons[name]));
        pick.append(node('span','',name || '全部来源'));
        pick.setAttribute('aria-pressed',String(name===onlySource));sheetBody.append(pick);
      }
    });
    provider.type = 'button';
    function setScope(name) {
      if (!onlySource && name) overviewScroll = $('main').scrollTop;
      onlySource = name; draw(); $('main').scrollTop = name ? 0 : overviewScroll;
    }
    pill.append($('#search svg').cloneNode(true), input, clear, provider);
    const go = node('button', 'query-submit', '搜索'); go.type = 'submit';
    bar.append(backButton, pill, go);
    const types = node('div', 'query-types'), results = node('div', 'query-results');
    types.setAttribute('role','tablist'); types.setAttribute('aria-label','搜索结果类型');
    page.append(bar,types,results); host.append(page);

    function submit(value) {
      if (!value.trim()) return;
      query = draft = input.value = value.trim();
      recentWords = [query, ...recentWords.filter(w => w !== query)];
      editing = false; input.blur(); draw(); $('main').scrollTop = 0;
    }
    bar.onsubmit = event => { event.preventDefault(); submit(input.value); };
    input.oninput = () => {
      draft = input.value;
      if (!draft.trim()) { query = ''; editing = false; }
      draw();
    };
    function history() {
      if (!recentWords.length) { results.append(node('p','query-empty','输入关键词，搜索歌曲、歌手、歌单')); return; }
      const header = node('div','recent-heading');
      header.append(node('h2','','搜索历史'), button('history-edit',editing?'完成':'管理',()=>{editing=!editing;draw();}));
      const words = node('div','recent-words');
      recentWords.forEach(word => {
        const b = button('recent-word','',()=>{
          if (!editing) { submit(word); return; }
          recentWords = recentWords.filter(w => w!==word); draw();
        });
        b.setAttribute('aria-label', (editing?'删除记录':'搜索')+word);
        b.append(node('span','recent-text',word));
        if(editing || searchLayout!=='compact') b.append(node('span','recent-end',editing?'×':'↗'));
        words.append(b);
      });
      results.append(header,words);
      if(editing) results.append(button('history-clear','清空搜索历史',()=>{
        openSheet('清空搜索历史？');
        sheetBody.append(button('sheet-action','清空',()=>{ recentWords=[];editing=false;sheet.close();draw(); }));
      }));
    }
    function emphasize(text) {
      const fragment = document.createDocumentFragment();
      const at = text.toLowerCase().indexOf(query.toLowerCase());
      if(at<0) fragment.append(text);
      else fragment.append(text.slice(0,at),node('mark','',text.slice(at,at+query.length)),text.slice(at+query.length));
      return fragment;
    }
    function resultRow(target, title, subtitle, cover, action, first, track=false) {
      const b=button('query-result'+(first?' first':''),'',action);
      b.setAttribute('aria-label',(track?'播放':'打开')+title);
      const text=node('span','result-copy'), name=node('strong',''), by=node('small','');
      name.append(emphasize(title));by.append(emphasize(subtitle));text.append(name,by);
      const end=node('span','result-action');
      if(track) end.innerHTML=data.play; else end.textContent='›';
      b.append(image(cover),text,end);target.append(b);
    }
    function draw() {
      types.replaceChildren();results.replaceChildren();provider.replaceChildren();
      const providers = combinedSearch ? (onlySource ? [onlySource] : localSources) : [source];
      const scopeName = combinedSearch ? onlySource || '全部来源' : source;
      provider.classList.toggle('source-stack',providers.length>1);
      providers.forEach(name=>provider.append(image(sourceIcons[name])));
      provider.setAttribute('aria-label',`搜索范围：${scopeName}`);
      backButton.setAttribute('aria-label',onlySource?'返回全部来源':'返回首页');
      clear.hidden=!draft;go.hidden=!draft.trim() || draft.trim()===query;
      types.hidden=!query;
      if (!query) {history();return;}
      const kinds=[...new Set(providers.flatMap(name=>searchKindsBySource[name]))];
      if(!kinds.includes(kind))kind=kinds[0];
      for(const name of kinds){const b=button('',name,()=>{kind=name;draw();$('main').scrollTop=0;});b.setAttribute('role','tab');b.setAttribute('aria-selected',String(name===kind));types.append(b);}
      const match=text=>text.toLowerCase().includes(query.toLowerCase());
      const eligible=providers.filter(name=>searchKindsBySource[name].includes(kind));
      const groups=eligible.map(name=>({name,rows:matchingRows(name,match)}));
      for(const {name,rows} of groups) {
        if(!rows.length)continue;
        const group=node('div','provider-group');results.append(group);
        if(combinedSearch){
          const header=node('div','provider-heading');const logo=image(sourceIcons[name]);
          header.append(logo,node('strong','',name));
          if(onlySource)header.append(button('view-provider','全部来源',()=>setScope('')));
          else if(rows.length>2)header.append(button('view-provider',`查看全部 ${rows.length} ›`,()=>setScope(name)));
          group.append(header);
        }
        const preview=combinedSearch&&!onlySource?rows.slice(0,2):rows;
        preview.forEach((drawRow,i)=>drawRow(group,i===0));
      }
      const emptySources=groups.filter(group=>!group.rows.length).map(group=>group.name);
      if(combinedSearch&&results.childElementCount&&emptySources.length)results.append(node('p','provider-empty',`${emptySources.join('、')} 没有匹配的${kind}`));
      if(!results.childElementCount){
        results.append(node('p','query-empty',`${onlySource ? onlySource+' · ' : ''}没有找到“${query}”的相关${kind}`));
        if(onlySource)results.append(button('search-wider','查看全部来源',()=>setScope('')));
      }
    }
    function matchingRows(name,match) {
      const songs=data.songs.flatMap((_,i)=>name==='酷狗音乐'||catalog[i].provider===name?[recording(i,name)]:[]);
      if(combinedSearch){
        const extras=name==='酷狗音乐'?[['星晴','周杰伦'],['星辰大海','黄霄雲']]:[['夜空中最亮的星','逃跑计划']];
        const recordings=extras.map(([title,artist])=>({provider:name,preview:{name:title,by:artist,cover:'media/vinyl.png'}}));
        if(name==='Subsonic') songs.unshift(...recordings); else songs.push(...recordings);
      }
      if(kind==='曲目'){
        const hits=songs.filter(t=>{const m=trackInfo(t);return match(m.name)||match(m.by);});
        return hits.map((t,i)=>(host,first)=>{const m=trackInfo(t);resultRow(host,m.name,m.by,m.cover,()=>startQueue(hits,i),first,true);});
      }
      if(kind==='歌单')return lists.filter(l=>match(l[0])).map(l=>host=>band(host,l,name));
      const isArtist=kind==='歌手',entities=new Map();
      for(const t of songs){const m=trackInfo(t),title=isArtist?m.by:m.name;if(match(title)||(!isArtist&&match(m.by))){if(!entities.has(title))entities.set(title,[]);entities.get(title).push(t);}}
      return [...entities].map(([title,items])=>host=>{
        const m=trackInfo(items[0]);
        resultRow(host,title,isArtist?'歌手':m.by,m.cover,()=>enter(title,h=>{
          items.forEach((t,i)=>{const info=trackInfo(t);resultRow(h,info.name,`${info.by} · ${name}`,info.cover,()=>startQueue(items,i),false,true);});
        }),false);
      });
    }
    draw();if(focusField){input.focus({preventScroll:true});focusField=false;}
  });
}
$('#search').onclick=()=>openSearchStudy();
if(window.ryugiProps?.searchLayout)openSearchStudy(window.ryugiProps.query || '',false,window.ryugiProps.onlySource || '');
