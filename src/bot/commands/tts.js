import { SlashCommandBuilder } from "discord.js";

export default {
  data: new SlashCommandBuilder()
    .setName("tts")
    .setDescription("현재 음성 채널에서 입력한 내용을 읽어 줍니다.")
    .addStringOption((option) => option.setName("내용").setDescription("읽어 줄 내용").setRequired(true))
    .addStringOption((option) => option.setName("언어").setDescription("읽을 언어").setRequired(false).addChoices(
      { name: "한국어", value: "KR" },
      { name: "영어", value: "EN" },
      { name: "일본어", value: "JP" },
      { name: "중국어", value: "ZH" },
      { name: "스페인어", value: "ES" },
      { name: "프랑스어", value: "FR" }
    ))
    .addStringOption((option) => option.setName("목소리").setDescription("Melo TTS 목소리").setRequired(false).setAutocomplete(true)),
  async execute(interaction, context) {
    await interaction.deferReply({ ephemeral: true });
    try {
      await context.services.tts.speak(interaction, interaction.options.getString("내용", true), {
        language: interaction.options.getString("언어") || context.config.meloTtsLanguage,
        speaker: interaction.options.getString("목소리") || context.config.meloTtsSpeaker
      });
      return interaction.editReply("TTS 재생을 완료했습니다.");
    } catch (error) {
      return interaction.editReply(error.message || "TTS를 재생하지 못했습니다.");
    }
  }
};
