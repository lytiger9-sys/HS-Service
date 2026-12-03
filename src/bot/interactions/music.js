import { ActionRowBuilder, MessageFlags, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { buildMusicPanelPayload, buildMusicQueuePayload } from "../../services/musicPanelService.js";

export function buildMusicSearchModal() {
  return new ModalBuilder()
    .setCustomId("music:search")
    .setTitle("음악 검색")
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("music-query")
        .setLabel("곡 제목 또는 YouTube 링크")
        .setPlaceholder("예: 도규 그만 만날까?")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(500)
    ));
}

export function buildMusicVolumeModal() {
  return new ModalBuilder()
    .setCustomId("music:volume")
    .setTitle("기본 볼륨 설정")
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("music-volume-value")
        .setLabel("볼륨 (0-100)")
        .setPlaceholder("50")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMinLength(1)
        .setMaxLength(3)
    ));
}

async function replyAction(interaction, action, successMessage) {
  await interaction.deferReply({ ephemeral: true });
  try {
    const result = await action();
    const message = typeof successMessage === "function" ? successMessage(result) : successMessage;
    return interaction.editReply(message || "음악 작업을 완료했습니다.");
  } catch (error) {
    return interaction.editReply(error.message || "음악 명령을 실행하지 못했습니다.");
  }
}

export async function handleMusicButton(interaction, context) {
  if (!interaction.customId.startsWith("music:")) return false;
  const [, action, index] = interaction.customId.split(":");

  if (action === "popular") return replyAction(
    interaction,
    () => context.services.music.play(interaction, "인기 음악"),
    (track) => `**${track?.info?.title || "인기 음악"}**을 재생목록에 추가했습니다.`
  );
  if (action === "queue") {
    const payload = buildMusicQueuePayload(context.services.music.getQueue(interaction.guildId));
    await interaction.reply({ ...payload, flags: payload.flags | MessageFlags.Ephemeral, fetchReply: true });
    context.services.music.registerQueueMessage(interaction.guildId, await interaction.fetchReply());
    return;
  }
  if (action === "remove") {
    let removed;
    try {
      removed = await context.services.music.removeQueuedTrack(interaction.guildId, index);
    } catch (error) {
      return interaction.reply({ content: error.message || "대기열 곡을 삭제하지 못했습니다.", ephemeral: true });
    }
    await interaction.update(buildMusicQueuePayload(context.services.music.getQueue(interaction.guildId)));
    return interaction.followUp({ content: `대기열에서 **${removed.info?.title || "곡"}**을 삭제했습니다.`, ephemeral: true });
  }
  if (action === "copy") {
    const track = context.services.music.getQueuedTrack(interaction.guildId, index);
    if (!track) return interaction.reply({ content: "해당 대기열 곡을 찾을 수 없습니다.", ephemeral: true });
    return interaction.reply({ content: track.info?.uri || track.info?.title || "곡 링크가 없습니다.", ephemeral: true });
  }
  if (action === "previous") return replyAction(interaction, () => context.services.music.previous(interaction.guildId), "이전 곡으로 변경했습니다.");
  if (action === "pause") return replyAction(
    interaction,
    () => context.services.music.togglePause(interaction.guildId),
    (paused) => paused ? "음악을 일시정지했습니다." : "음악을 재개했습니다."
  );
  if (action === "skip") return replyAction(interaction, () => context.services.music.skip(interaction.guildId), "다음 곡으로 넘겼습니다.");
  if (action === "stop") return replyAction(interaction, () => context.services.music.stop(interaction.guildId), "음악을 중지했습니다.");
  if (action === "volume") return interaction.showModal(buildMusicVolumeModal());
  if (action === "autoplay") {
    const enabled = await context.services.music.toggleAutoplay(interaction.guildId);
    return interaction.reply({ content: `자동재생을 ${enabled ? "ON" : "OFF"}로 변경했습니다.`, ephemeral: true });
  }
  return interaction.reply({ content: "알 수 없는 음악 버튼입니다.", ephemeral: true });
}

export async function handleMusicModal(interaction, context) {
  if (interaction.customId === "music:volume") {
    const volume = Number(interaction.fields.getTextInputValue("music-volume-value"));
    if (!Number.isInteger(volume) || volume < 0 || volume > 100) {
      return interaction.reply({ content: "볼륨은 0부터 100 사이의 숫자로 입력해 주세요.", ephemeral: true });
    }
    await context.services.music.setVolume(interaction.guildId, volume);
    return interaction.reply({ content: `볼륨을 ${volume}%로 설정했습니다.`, ephemeral: true });
  }
  return false;
}

export { buildMusicPanelPayload };
