import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder
} from "discord.js";

export function buildMusicPanelPayload(settings = {}) {
  const volume = Number.isInteger(settings.volume) ? settings.volume : 50;
  const autoplay = settings.autoplay !== false;
  const voiceChannel = settings.voiceChannelId ? `<#${settings.voiceChannelId}>` : "미정";
  const currentTrack = settings.currentTrack?.info?.title || settings.currentTrack?.title || "미정";
  const paused = settings.paused === true;
  const container = new ContainerBuilder()
    .setAccentColor(0x5865f2)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent("## VC Music"))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      "이 채널에 곡 제목이나 YouTube 링크를 입력하면 바로 재생목록에 추가합니다.\n\n" +
      `**봇이 참가한 채널:** ${voiceChannel}\n` +
      `**현재 곡:** ${currentTrack}`
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("music:popular").setLabel("✦ 인기차트").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("music:volume").setEmoji({ name: "Volume", id: "1577662454908063784" }).setLabel(`볼륨조절 ${volume}%`).setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music:queue").setLabel("☷ 대기열").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music:autoplay").setLabel(`↻ 자동재생 ${autoplay ? "ON" : "OFF"}`).setStyle(ButtonStyle.Success)
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("music:previous").setLabel("|◀ 이전곡").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music:pause").setEmoji({ name: "Pause", id: "1577662873843539989" }).setLabel(paused ? "재개" : "일시정지").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("music:skip").setLabel("▶| 다음곡").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("music:stop").setLabel("■ 정지").setStyle(ButtonStyle.Danger)
    ))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent("-# Powered by Veloxcore Labs"));

  return { flags: MessageFlags.IsComponentsV2, components: [container] };
}

function trackLink(track, index = null) {
  const title = track?.info?.title || "알 수 없는 곡";
  const uri = track?.info?.uri;
  const label = uri ? `[${title}](${uri})` : title;
  return index == null ? label : `${index}. ${label}`;
}

function formatDuration(ms) {
  const seconds = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  return `(${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")})`;
}

function youtubeThumbnail(track) {
  if (track?.info?.artworkUrl) return track.info.artworkUrl;
  const uri = String(track?.info?.uri || "");
  try {
    const url = new URL(uri);
    const videoId = url.hostname === "youtu.be"
      ? url.pathname.slice(1)
      : url.searchParams.get("v");
    return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "";
  } catch {
    return "";
  }
}

export function buildMusicQueuePayload(queue) {
  const container = new ContainerBuilder()
    .setAccentColor(0x5865f2)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent("## 대기열"))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true));

  if (queue.current) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `▶ 재생 중 · ${queue.tracks?.length || 0}곡 대기 중\n${trackLink(queue.current)} ${formatDuration(queue.current.info?.length)}`
    ));
  }

  if (queue.tracks?.length) {
    queue.tracks.slice(0, 20).forEach((track, index) => {
      container
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${trackLink(track, index + 1)} ${formatDuration(track.info?.length)}`))
        .addActionRowComponents(new ActionRowBuilder().addComponents(
          new ButtonBuilder().setCustomId(`music:remove:${index}`).setEmoji({ name: "delete", id: "1577665271139930283" }).setStyle(ButtonStyle.Danger),
          new ButtonBuilder().setCustomId(`music:copy:${index}`).setEmoji({ name: "copy", id: "1577665416376094832" }).setStyle(ButtonStyle.Success)
        ));
    });
  } else if (!queue.current) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent("현재 대기열이 비어 있습니다."));
  }

  container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  const artwork = youtubeThumbnail(queue.current);
  if (artwork) container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(artwork)));
  return { flags: MessageFlags.IsComponentsV2, components: [container] };
}
