import { Client, GatewayIntentBits } from "discord.js";

export function createNoticeDmService(context) {
  async function send({ guild, token, settings }) {
    const normalizedToken = String(token || "").trim();
    if (!normalizedToken) throw new Error("공지 DM을 보낼 봇 토큰을 입력해 주세요.");

    const tempBot = new Client({
      intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.DirectMessages]
    });

    await tempBot.login(normalizedToken).catch((error) => {
      tempBot.destroy();
      throw new Error(`입력한 토큰으로 봇에 로그인할 수 없습니다: ${error.message}`);
    });

    const targetGuild = tempBot.guilds.cache.get(guild.id);
    if (!targetGuild) {
      tempBot.destroy();
      throw new Error("입력한 봇이 현재 선택한 서버에 들어와 있지 않습니다.");
    }

    void (async () => {
      let sentCount = 0;
      try {
        const members = await targetGuild.members.fetch();
        for (const member of members.values()) {
          if (member.user.bot) continue;
          try {
            if (settings.mode === "message") {
              const message = String(settings.message || settings.description || "")
                .replace(/\{user\}/gi, `<@${member.id}>`)
                .trim();
              await member.send({
                content: message,
                allowedMentions: { users: message.includes(`<@${member.id}>`) ? [member.id] : [] }
              });
            } else {
              await member.send(context.services.embeds.buildPayload(targetGuild, settings, {
                recipientId: member.id,
                disableEveryoneMentions: true,
                disableRoleMentions: true,
                recipientToken: "{user}"
              }));
            }
            sentCount += 1;
            await new Promise((resolve) => setTimeout(resolve, 1000));
          } catch (error) {
            console.warn(`[notice-dm] failed for ${member.id}:`, error.message);
          }
        }
        console.log(`[notice-dm] completed for ${guild.id}: ${sentCount} sent`);
      } catch (error) {
        console.error(`[notice-dm] failed for ${guild.id}:`, error);
      } finally {
        tempBot.destroy();
      }
    })();

    return { started: true };
  }

  return { send };
}
