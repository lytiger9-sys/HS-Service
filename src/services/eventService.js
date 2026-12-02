import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, SeparatorBuilder, TextDisplayBuilder } from "discord.js";
import { randomUUID } from "node:crypto";

function channelFor(guild, channelId) {
  const cached = guild.channels.cache.get(channelId);
  return cached?.isTextBased?.() ? cached : null;
}

function durationHours(value) {
  return Math.max(1, Math.min(720, Number(value) || 24));
}

function isLastMessageEvent(event) {
  return event?.type === "lastMessage" || event?.type === "silence";
}

function eventPayload(event, ended = false) {
  const participants = Object.keys(event.participants || {}).length;
  const lines = [
    `상품: ${event.prizeName}`,
    isLastMessageEvent(event) ? "조건: 설정 채널에서 지정 시간 동안 마지막 메시지를 보내지 않은 멤버" : `참가자: ${participants}명`,
    `추첨 인원: ${isLastMessageEvent(event) ? 1 : event.winnerCount}명`,
    ended ? "상태: 이벤트 종료" : `마감: <t:${Math.floor(new Date(event.expiresAt).getTime() / 1000)}:R>`
  ];
  const container = new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${event.name}\n${event.description || ""}\n\n${lines.join("\n")}`))
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true));
  if (!isLastMessageEvent(event)) container.addActionRowComponents(eventComponents(event, ended)[0]);
  container
    .addSeparatorComponents(new SeparatorBuilder().setDivider(true))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent("Powered by VC-Service"));
  return { flags: MessageFlags.IsComponentsV2, components: [container] };
}

function eventComponents(event, disabled = false) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`event:join:${event.id}`)
      .setLabel(`참가하기 (${Object.keys(event.participants || {}).length})`)
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled)
  )];
}

export function createEventService(context, guildState) {
  async function get(guildId, id) {
    await guildState.ensure(guildId);
    return guildState.snapshot(guildId).events?.[id] || null;
  }

  async function list(guildId) {
    await guildState.ensure(guildId);
    return Object.values(guildState.snapshot(guildId).events || {}).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async function create(guildId, payload) {
    const settings = await context.services.settings.getSettings(guildId);
    if (settings.events?.enabled === false) throw new Error("현재 이벤트 기능이 꺼져 있습니다.");
    if (!settings.events?.channelId) throw new Error("이벤트 게시 채널을 먼저 설정하세요.");
    const name = String(payload.name || settings.events.name || "서버 이벤트").trim();
    const prizeName = String(payload.prizeName || settings.events.prizeName || "이벤트 상품").trim();
    const prizeContent = String(payload.prizeContent || settings.events.prizeContent || "").trim();
    if (!name || !prizeName || !prizeContent) throw new Error("이벤트 이름, 상품 이름, 상품 내용을 입력하세요.");
    const hours = durationHours(payload.durationHours ?? settings.events.durationHours);
    const event = {
      id: randomUUID(), guildId, type: isLastMessageEvent(settings.events) ? "lastMessage" : "button", channelId: settings.events.channelId, messageId: "",
      name: name.slice(0, 256), description: String(payload.description || settings.events.description || "").trim().slice(0, 4000), prizeName: String(payload.prizeName || settings.events.prizeName || "이벤트 상품").trim().slice(0, 256), prizeContent: String(payload.prizeContent || settings.events.prizeContent || "").trim().slice(0, 4000), winnerCount: Math.max(1, Math.min(100, Number(payload.winnerCount ?? settings.events.winnerCount) || 1)),
      durationHours: hours, expiresAt: new Date(Date.now() + hours * 3600000).toISOString(),
      participants: {}, messageAuthors: {}, winners: [], ended: false, dmResults: {}, createdAt: new Date().toISOString(), createdBy: payload.createdBy || ""
    };
    await guildState.patch(guildId, (state) => { state.events ??= {}; state.events[event.id] = event; return event; });
    return event;
  }

  async function recordMessage(message) {
    if (!message.guild || message.author?.bot || !message.channelId) return false;
    const events = await list(message.guild.id);
    const active = events.filter((event) => isLastMessageEvent(event) && !event.ended && event.channelId === message.channelId && new Date(event.expiresAt) > new Date());
    if (!active.length) return false;
    await guildState.patch(message.guild.id, (state) => {
      for (const event of active) {
        state.events[event.id].messageAuthors ??= {};
        state.events[event.id].messageAuthors[message.author.id] = { tag: message.author.tag, sentAt: new Date().toISOString() };
      }
      return state.events;
    });
    return true;
  }

  async function publish(guildId) {
    const guild = await context.client.guilds.fetch(guildId).catch(() => null);
    if (!guild) throw new Error("서버를 찾을 수 없습니다.");
    const settings = await context.services.settings.getSettings(guildId);
    const channel = channelFor(guild, settings.events?.channelId) || await guild.channels.fetch(settings.events?.channelId).catch(() => null);
    if (!channel?.isTextBased?.()) throw new Error("이벤트 게시 채널을 찾을 수 없습니다.");
    const event = await create(guildId, {});
    try {
      const message = await channel.send(eventPayload(event));
      await guildState.patch(guildId, (state) => { state.events[event.id].messageId = message.id; return state.events[event.id]; });
      return event;
    } catch (error) {
      await guildState.patch(guildId, (state) => { delete state.events?.[event.id]; return state.events; }).catch(() => null);
      throw error;
    }
  }

  async function participate(interaction, eventId) {
    const event = await get(interaction.guildId, eventId);
    if (!event || event.ended || new Date(event.expiresAt) <= new Date()) throw new Error("이미 종료된 이벤트입니다.");
    if (event.participants?.[interaction.user.id]) return { already: true };
    await guildState.patch(interaction.guildId, (state) => {
      state.events[eventId].participants ??= {};
      state.events[eventId].participants[interaction.user.id] = { tag: interaction.user.tag, joinedAt: new Date().toISOString() };
      return state.events[eventId];
    });
    const updated = await get(interaction.guildId, eventId);
    if (interaction.message?.editable) await interaction.message.edit(eventPayload(updated)).catch(() => null);
    return { already: false };
  }

  const finishing = new Set();

  async function finish(guildId, eventId) {
    const lockKey = `${guildId}:${eventId}`;
    if (finishing.has(lockKey)) return false;
    finishing.add(lockKey);
    try {
      const event = await get(guildId, eventId);
    if (!event || event.ended || new Date(event.expiresAt) > new Date()) return false;
    let ids = Object.keys(event.participants || {});
    if (isLastMessageEvent(event)) {
      const guild = await context.client.guilds.fetch(guildId).catch(() => null);
      if (guild) {
        await guild.members.fetch().catch(() => null);
        ids = guild.members.cache.filter((member) => !member.user.bot && !event.messageAuthors?.[member.id]).map((member) => member.id);
      } else {
        ids = [];
      }
    }
    const shuffled = [...ids];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
    }
    const winners = shuffled.slice(0, Math.min(isLastMessageEvent(event) ? 1 : event.winnerCount, shuffled.length));
    await guildState.patch(guildId, (state) => { state.events[eventId].ended = true; state.events[eventId].winners = winners; return state.events[eventId]; });
    const guild = await context.client.guilds.fetch(guildId).catch(() => null);
    const channel = guild && (channelFor(guild, event.channelId) || await guild.channels.fetch(event.channelId).catch(() => null));
    if (channel?.isTextBased?.() && event.messageId) {
      const original = await channel.messages.fetch(event.messageId).catch(() => null);
      if (original) await original.edit(eventPayload({ ...event, ended: true }, true)).catch(() => null);
    }
    const winnerText = winners.length ? winners.map((id) => `<@${id}>`).join(", ") : "참가자가 없어 당첨자가 없습니다.";
    const resultPayload = eventPayload({ ...event, description: `당첨자: ${winnerText}` }, true);
    if (channel?.isTextBased?.()) await channel.send(resultPayload).catch(() => null);
    for (const userId of winners) {
      const user = await context.client.users.fetch(userId).catch(() => null);
      if (!user) continue;
      const ok = await user.send(`축하합니다. ${event.name}에 당첨되었습니다.\n상품: ${event.prizeName}\n\n${event.prizeContent || "상품 내용이 별도로 설정되지 않았습니다."}`).then(() => true).catch(() => false);
      await guildState.patch(guildId, (state) => { state.events[eventId].dmResults ??= {}; state.events[eventId].dmResults[userId] = ok ? "sent" : "failed"; return state.events[eventId]; });
    }
    return true;
    } finally {
      finishing.delete(lockKey);
    }
  }

  async function processExpirations() {
    for (const guild of context.client?.guilds.cache.values() || []) {
      for (const event of await list(guild.id)) await finish(guild.id, event.id).catch(() => null);
    }
  }

  return { get, list, create, publish, participate, finish, processExpirations, recordMessage, eventPayload, eventComponents };
}
