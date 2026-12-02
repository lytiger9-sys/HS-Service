import { ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } from "discord.js";
import { AuditLogEvent, ChannelType } from "discord.js";
import { palette } from "../shared/embeds.js";
import { formatDurationMinutes } from "../shared/time.js";

const OVERVIEW_CATEGORY_NAME = "개요";
const OVERVIEW_STAT_PREFIXES = ["전체 인원 수", "봇 수", "인원 수", "인원수"];

export function isOverviewStatsChannel(channel) {
  if (!channel || channel.type !== ChannelType.GuildVoice) return false;
  const parent = channel.parent || channel.guild?.channels?.cache?.get(channel.parentId);
  return parent?.name === OVERVIEW_CATEGORY_NAME
    && OVERVIEW_STAT_PREFIXES.some((prefix) => String(channel.name || "").startsWith(`${prefix}:`));
}

export function createServerAuditLogService(context) {
  function componentsLog(title, description, fields = []) {
    const container = new ContainerBuilder()
      .setAccentColor(palette.info)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}`))
      .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(description));
    if (fields.length) {
      container.addSeparatorComponents(new SeparatorBuilder().setDivider(true));
      container.addTextDisplayComponents(new TextDisplayBuilder().setContent(fields.map((field) => `**${field.name}**\n${field.value}`).join("\n\n")));
    }
    return { flags: MessageFlags.IsComponentsV2, components: [container], allowedMentions: { parse: [] } };
  }

  async function send(guildId, eventKey, title, description, fields = []) {
    return context.services.logs.sendLogByKey(guildId, eventKey, componentsLog(title, description, fields));
  }

  async function handleGuildUpdate(oldGuild, newGuild) {
    const changes = [];
    if (oldGuild.name !== newGuild.name) changes.push(`이름: ${oldGuild.name} → ${newGuild.name}`);
    if (oldGuild.icon !== newGuild.icon) changes.push("아이콘이 변경되었습니다.");
    if (oldGuild.banner !== newGuild.banner) changes.push("배너가 변경되었습니다.");
    if (!changes.length) return false;
    await send(newGuild.id, "serverIdentityChange", "서버 정보 변경", changes.join("\n"));
    return true;
  }

  async function findRecentExecutor(guild, action, targetId) {
    const logs = await guild.fetchAuditLogs({ type: action, limit: 8 }).catch(() => null);
    const entry = logs?.entries.find((item) => String(item.target?.id || item.targetId) === String(targetId) && Date.now() - item.createdTimestamp < 15000);
    return entry?.executor || null;
  }

  async function handleMemberUpdate(oldMember, newMember) {
    if (!newMember?.guild || !oldMember?.roles?.cache || !newMember?.roles?.cache) return false;
    const oldTimeout = oldMember.communicationDisabledUntilTimestamp || null;
    const newTimeout = newMember.communicationDisabledUntilTimestamp || null;
    if (oldTimeout !== newTimeout) {
      const executor = await findRecentExecutor(newMember.guild, AuditLogEvent.MemberUpdate, newMember.id);
      if (executor && String(executor.id) !== String(context.client.user?.id)) {
        const action = newTimeout ? `타임아웃 ${formatDurationMinutes((newTimeout - Date.now()) / 60000)}` : "타임아웃 해제";
        await send(newMember.guild.id, "moderationAction", "유저 제재", `관리자 <@${executor.id}>에 의해 <@${newMember.id}>가 ${action} 되었습니다.`, [
          { name: "관리자", value: `<@${executor.id}>`, inline: true },
          { name: "대상", value: `<@${newMember.id}>`, inline: true }
        ]);
      }
      if (!oldMember.roles?.cache || !newMember.roles?.cache) return true;
    }

    // @everyone 역할 ID 명확히 추출 (guild.roles.everyone.id 활용)
    const everyoneRoleId = newMember.guild.roles?.everyone?.id || newMember.guild.id;

    const added = [...newMember.roles.cache.values()].filter((role) => !oldMember.roles.cache.has(role.id) && role.id !== everyoneRoleId);
    const removed = [...oldMember.roles.cache.values()].filter((role) => !newMember.roles.cache.has(role.id) && role.id !== everyoneRoleId);
    
    if (!added.length && !removed.length) return false;
    const lines = [];
    if (added.length) lines.push(`지급: ${added.map((role) => `<@&${role.id}>`).join(", ")}`);
    if (removed.length) lines.push(`회수: ${removed.map((role) => `<@&${role.id}>`).join(", ")}`);
    await send(newMember.guild.id, "roleChange", "역할 변경", `${newMember} (${newMember.user.tag})\n${lines.join("\n")}`, [
      { name: "사용자", value: `${newMember.user.tag} (${newMember.id})`, inline: false }
    ]);
    return true;
  }

  async function handleMemberRemove(member) {
    if (!member?.guild) return false;
    const executor = await findRecentExecutor(member.guild, AuditLogEvent.MemberKick, member.id);
    if (!executor || String(executor.id) === String(context.client.user?.id)) return false;
    return send(member.guild.id, "moderationAction", "유저 제재", `관리자 <@${executor.id}>에 의해 <@${member.id}>가 강제퇴장 되었습니다.`, [
      { name: "관리자", value: `<@${executor.id}>`, inline: true },
      { name: "대상", value: `<@${member.id}>`, inline: true }
    ]);
  }

  async function handleBanAdd(ban) {
    if (!ban?.guild || !ban.user) return false;
    const executor = await findRecentExecutor(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    if (!executor || String(executor.id) === String(context.client.user?.id)) return false;
    return send(ban.guild.id, "moderationAction", "유저 제재", `관리자 <@${executor.id}>에 의해 <@${ban.user.id}>가 서버차단 되었습니다.`, [
      { name: "관리자", value: `<@${executor.id}>`, inline: true },
      { name: "대상", value: `<@${ban.user.id}>`, inline: true }
    ]);
  }

  async function handleChannelCreate(channel) {
    if (!channel.guild || isOverviewStatsChannel(channel)) return false;
    const eventKey = channel.type === 4 ? "categoryChange" : "channelChange";
    const label = channel.type === 4 ? channel.name : `<#${channel.id}>`;
    return send(channel.guild.id, eventKey, channel.type === 4 ? "카테고리 추가" : "채널 추가", `${label}이(가) 추가되었습니다.`);
  }

  async function handleChannelDelete(channel) {
    if (!channel.guildId || isOverviewStatsChannel(channel)) return false;
    if (channel.type === ChannelType.GuildCategory) {
      return send(channel.guildId, "securityChannelId", "카테고리 삭제", `${channel.name || channel.id}이(가) 삭제되었습니다.`);
    }
    const eventKey = channel.type === 4 ? "categoryChange" : "channelChange";
    return send(channel.guildId, eventKey, channel.type === 4 ? "카테고리 삭제" : "채널 삭제", `${channel.name || channel.id}이(가) 삭제되었습니다.`);
  }

  async function handleChannelUpdate(oldChannel, newChannel) {
    if (!newChannel.guild || isOverviewStatsChannel(newChannel) || isOverviewStatsChannel(oldChannel)) return false;

    const nameChanged = oldChannel.name !== newChannel.name;
    const parentChanged = oldChannel.parentId !== newChannel.parentId;
    const topicChanged = oldChannel.topic !== newChannel.topic;
    if (!nameChanged && !parentChanged && !topicChanged) return false;

    if (parentChanged && newChannel.type !== 4) {
      const beforeParent = oldChannel.parentId ? `<#${oldChannel.parentId}>` : "없음";
      const afterParent = newChannel.parentId ? `<#${newChannel.parentId}>` : "없음";
      return send(
        newChannel.guild.id,
        "categoryChange",
        "채널 카테고리 변경",
        `<#${newChannel.id}>의 카테고리가 변경되었습니다.`,
        [{ name: "변경 전", value: beforeParent, inline: true }, { name: "변경 후", value: afterParent, inline: true }]
      );
    }

    if (nameChanged) {
      const eventKey = newChannel.type === 4 ? "categoryChange" : "channelChange";
      const afterLabel = newChannel.type === 4 ? newChannel.name : `<#${newChannel.id}>`;
      return send(newChannel.guild.id, eventKey, newChannel.type === 4 ? "카테고리 수정" : "채널 수정", `${oldChannel.name} → ${afterLabel}`);
    }

    if (topicChanged) {
      return send(newChannel.guild.id, "channelChange", "채널 주제 변경", `<#${newChannel.id}>의 채널 주제가 변경되었습니다.`);
    }

    return false;
  }

  return { handleGuildUpdate, handleMemberUpdate, handleMemberRemove, handleBanAdd, handleChannelCreate, handleChannelDelete, handleChannelUpdate };
}
