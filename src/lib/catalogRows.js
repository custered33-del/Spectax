/**
 * Catalog rows travel without the parts that can be rebuilt from the id
 * (YouTube embed / page / thumbnail links, TikTok embed / page links). That
 * keeps catalog.json about a third smaller on a phone connection.
 * Shared by scripts/ingest.mjs (compact) and lib/catalog.js (expand).
 */
export function compactRow(row) {
  const r = { ...row };
  if (r.platform === 'youtube') {
    delete r.embed_url;
    delete r.source_url;
    delete r.thumbnail_url;
  } else if (r.platform === 'tiktok') {
    delete r.embed_url;
    delete r.source_url;
  }
  return r;
}

export function expandRow(row) {
  if (row.platform === 'youtube' && /^[\w-]{11}$/.test(row.video_id)) {
    const id = row.video_id;
    return {
      embed_url: `https://www.youtube.com/embed/${id}`,
      source_url: row.format === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`,
      thumbnail_url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      ...row,
    };
  }
  if (row.platform === 'tiktok' && /^\d{18,20}$/.test(row.video_id)) {
    const user = String(row.creator || '').replace(/^@/, '');
    return {
      embed_url: `https://www.tiktok.com/player/v1/${row.video_id}`,
      source_url: /^[\w.]{2,24}$/.test(user)
        ? `https://www.tiktok.com/@${user}/video/${row.video_id}`
        : `https://www.tiktok.com/embed/v2/${row.video_id}`,
      ...row,
    };
  }
  return row;
}
