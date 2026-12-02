import { isAllowedGuild } from "../../shared/guards.js";
import { handleSlashCommand } from "../interactions/slash.js";
import { handleButtonInteraction } from "../interactions/buttons.js";
import { handleSelectMenuInteraction } from "../interactions/selectMenus.js";
import { handleModalInteraction } from "../interactions/modals.js";
import { canUseFeature, featureDeniedMessage, interactionFeature } from "../../shared/planAccess.js";

export default async function handleInteractionCreate(interaction, context) {
  try {
    const feature = interactionFeature(interaction.customId || "");
    const guildAllowed = interaction.guildId ? await isAllowedGuild(context, interaction.guildId) : false;
    if (interaction.guildId && !guildAllowed && !feature) {
      return interaction.reply({ content: "허용된 서버에서만 작동합니다.", ephemeral: true }).catch(() => null);
    }
    if (interaction.guildId && feature) {
      const access = await canUseFeature(context, interaction.guildId, feature);
      if (!access.featureAllowed) {
        const message = access.reason === "work-stopped" ? "이 서버의 모든 작업이 라이센스 관리자에 의해 중지되었습니다." : access.reason === "feature-ban" ? "이 기능은 현재 관리자 점검 모드로 일시 중지되어 있습니다." : featureDeniedMessage(feature);
        return interaction.reply({ content: message, ephemeral: true }).catch(() => null);
      }
    }

    if (interaction.isChatInputCommand()) {
      await handleSlashCommand(interaction, context);
      return;
    }

    if (interaction.isAutocomplete()) {
      if (interaction.commandName === "tts") await context.services.tts.autocomplete(interaction);
      else await interaction.respond([]);
      return;
    }

    if (interaction.isButton()) {
      await handleButtonInteraction(interaction, context);
      return;
    }

    if (interaction.isStringSelectMenu()) {
      await handleSelectMenuInteraction(interaction, context);
      return;
    }

    if (interaction.isModalSubmit()) {
      await handleModalInteraction(interaction, context);
    }
  } catch (error) {
    const message = error?.message || "알 수 없는 오류가 발생했습니다.";
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp({ content: message, ephemeral: true }).catch(() => null);
    } else {
      await interaction.reply({ content: message, ephemeral: true }).catch(() => null);
    }
  }
}
