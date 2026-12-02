import ytDlp from "yt-dlp-exec";

export async function resolveAudio(query) {
  const target = /^https?:\/\//i.test(query) ? query : `ytsearch1:${query}`;
  const result = await ytDlp(target, {
    dumpSingleJson: true,
    noPlaylist: true,
    format: "bestaudio/best",
    skipDownload: true,
    quiet: true,
    noWarnings: true
  }, { timeout: 20_000 });
  const entry = result?.entries?.[0] || result;
  if (!entry?.url) throw new Error("yt-dlp가 재생 가능한 오디오 주소를 찾지 못했습니다.");
  return {
    url: entry.url,
    title: entry.title || query,
    webpageUrl: entry.webpage_url || query
  };
}
