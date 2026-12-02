const rowStyle = window.ryugiProps?.rowStyle;

function playlistRow({ title, metadata, cover, tracks, tone, open }) {
  const style = rowStyle ?? 'sleeve';
  const row = node('article', `playlist-row ${style}`);
  row.style.setProperty('--ink', tone);
  const browse = button('row-open', '', open);
  browse.setAttribute('aria-label', `打开歌单${title}`);
  const sleeve = node('span', 'row-art');
  sleeve.append(cover);
  const copy = node('span', 'row-copy');
  const heading = node('strong', 'row-title', title);
  const info = node('small', 'row-meta', metadata);
  if (style === 'poster') copy.append(info, heading);
  else copy.append(heading, info);
  if (style === 'index' && tracks.length) {
    const preview = tracks.slice(0, 2).map(t => data.songs[t.index][0]).join(' / ');
    copy.append(node('span', 'row-preview', preview));
  }
  browse.append(sleeve, copy);
  row.append(browse);
  if (tracks.length) {
    const playAll = button('row-play', '', () => startQueue(tracks, 0));
    playAll.setAttribute('aria-label', `播放歌单${title}`);
    const glyph = node('span', 'row-glyph');
    glyph.innerHTML = data.play;
    playAll.append(glyph);
    row.append(playAll);
  }
  return row;
}
