import { canUseFeature, featureDeniedMessage, getGuildPlanAccess } from "../../shared/planAccess.js";

export function commandFeature(commandName) {
  const name = String(commandName || "");
  if (["저장", "저장내용"].includes(name)) return "ticket";
  if (["메시지삭제", "제재조회", "허니팟차단", "허니팟추방", "허니팟해제"].includes(name)) return "security";
  if (["음성채널생성", "이모지스틸", "이모지목록", "이모지삭제", "이모지확대", "이모지추가", "스티커추가", "사운드스틸", "사운드목록", "사운드삭제", "tts", "음악패널"].includes(name)) return "voice";
  if (["서버정보", "입장순서", "관리자", "프로필", "복제", "카테고리삭제", "역할전체지금", "웹훅생성"].includes(name)) return "administrators";
  if (name === "역할지급채널") return "assignment";
  if (["닉네임적용", "닉네임랜덤", "닉네임초기화"].includes(name)) return "nickname";
  if (["도박", "캐시", "캐시지급", "생일"].includes(name)) return "shop";
  if (name === "구매로그") return "purchaseFeedback";
  if (["부스트로그켜기", "부스트로그끄기"].includes(name)) return "logs";
  if (name === "파트너메시지") return "partner";
  if (["보안제외", "보안적용"].includes(name)) return "security";
  if (name === "환율") return "events";
  return null;
}

export async function handleSlashCommand(interaction, context) {
  if (!interaction.inGuild()) {
    return interaction.reply({ content: "서버 안에서만 사용할 수 있습니다.", ephemeral: true });
  }

  const access = await getGuildPlanAccess(context, interaction.guildId);
  if (!access.allowed) {
    return interaction.reply({ content: "활성 라이선스가 있는 서버에서만 사용할 수 있습니다.", ephemeral: true });
  }

  const feature = commandFeature(interaction.commandName);
  const control = await context.services.adminControl?.get().catch(() => null);
  if (!feature && control?.otherCommandsEnabled === false && !access.bypass) {
    return interaction.reply({ content: "현재 관련 탭 외 명령어가 관리자 점검 모드로 중지되어 있습니다.", ephemeral: true });
  }
  if (feature) {
    const featureAccess = await canUseFeature(context, interaction.guildId, feature);
    if (!featureAccess.featureAllowed) {
      const message = featureAccess.reason === "feature-ban" ? "이 기능은 현재 관리자 점검 모드로 일시 중지되어 있습니다." : featureDeniedMessage(feature);
      return interaction.reply({ content: message, ephemeral: true });
    }
  }

  const command = context.commands.get(interaction.commandName);
  if (!command) {
    return interaction.reply({ content: "알 수 없는 명령어입니다.", ephemeral: true });
  }

  await command.execute(interaction, context);
}
