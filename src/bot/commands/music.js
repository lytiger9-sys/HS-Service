import { SlashCommandBuilder } from "discord.js";
import { buildMusicPanelPayload } from "../../services/musicPanelService.js";

export const musicPanel = {
  data: new SlashCommandBuilder()
    .setName("음악패널")
    .setDescription("Components V2 음악 제어 패널을 전송합니다."),
  async execute(interaction, context) {
    await context.services.music.registerPanelChannel(interaction.guildId, interaction.channelId);
    await interaction.reply({ content: "음악 패널을 게시했습니다.", ephemeral: true });
    const panel = await interaction.followUp({
      ...buildMusicPanelPayload(await context.services.music.getPanelSettings(interaction.guildId)),
      ephemeral: false,
      fetchReply: true
    });
    await context.services.music.registerPanelMessage(interaction.guildId, interaction.channelId, panel.id);
    return panel;
  }
};
