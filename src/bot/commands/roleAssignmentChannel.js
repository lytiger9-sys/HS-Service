import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

export default {
  data: new SlashCommandBuilder()
    .setName("역할지급채널")
    .setDescription("현재 채널에 메시지를 작성한 일반 유저에게 역할을 자동 지급합니다.")
    .addRoleOption((option) => option
      .setName("역할")
      .setDescription("메시지를 작성한 유저에게 지급할 역할")
      .setRequired(true)),

  async execute(interaction, context) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
      return interaction.reply({ content: "역할 관리 권한이 필요합니다.", ephemeral: true });
    }

    if (![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(interaction.channel?.type)) {
      return interaction.reply({ content: "텍스트 채널에서만 사용할 수 있습니다.", ephemeral: true });
    }

    const role = interaction.options.getRole("역할", true);
    if (role.id === interaction.guild.id || role.managed) {
      return interaction.reply({ content: "봇 연동 역할 또는 @everyone 역할은 자동 지급할 수 없습니다.", ephemeral: true });
    }
    if (role.permissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({ content: "Administrator 권한이 있는 역할은 자동 지급할 수 없습니다.", ephemeral: true });
    }
    if (!role.editable) {
      return interaction.reply({ content: "봇의 최고 역할을 지급할 역할보다 위로 올린 뒤 다시 시도해 주세요.", ephemeral: true });
    }

    await context.services.settings.updateSettings(interaction.guildId, {
      assignment: {
        enabled: true,
        channelId: interaction.channelId,
        roleId: role.id
      }
    });

    return interaction.reply({
      content: `이 채널에서 메시지를 작성한 일반 유저에게 **${role.name}** 역할을 자동 지급하도록 설정했습니다.`,
      ephemeral: true
    });
  }
};
