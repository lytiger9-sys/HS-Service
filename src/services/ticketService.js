import { ChannelType, PermissionFlagsBits } from "discord.js";
import {
  buildTicketBoardPayload,
  buildTicketChannelPayload,
  buildTicketCancelNoticePayload,
  buildTicketClosePromptPayload,
  buildTicketClosedNoticePayload,
  buildTicketQuestionModal,
  buildTicketAnswersFromInteraction,
  buildTicketCategoryMenuPayload,
  normalizeTicketSettings
} from "../shared/ticket.js";
import { slugifyDiscordName } from "../shared/naming.js";

async function resolveTextChannel(guild, channelId) {
  if (!channelId) {
    return null;
  }

  const cached = guild.channels.cache.get(channelId);
  if (cached?.isTextBased?.()) {
    return cached;
  }

  const fetched = await guild.channels.fetch(channelId).catch(() => null);
  return fetched?.isTextBased?.() ? fetched : null;
}

function findOpenTicket(guildState, guildId, userId) {
  const guild = guildState.snapshot(guildId);
  return Object.values(guild?.tickets ?? {}).find((ticket) => ticket.status === "open" && ticket.userId === userId) || null;
}

function getTicketRecord(guildState, guildId, channelId) {
  const guild = guildState.snapshot(guildId);
  return guild?.tickets?.[channelId] || null;
}

function getTicketSettings(settings) {
  return normalizeTicketSettings(settings?.ticket || {});
}

export function createTicketService(context, guildState) {
  const pendingDeletionTimers = new Map();

  async function getSettings(guildId) {
    const settings = await context.services.settings.getSettings(guildId);
    return getTicketSettings(settings);
  }

  async function getCategory(guildId, categoryId) {
    const settings = await getSettings(guildId);
    return settings.categories.find((category) => category.id === categoryId) || null;
  }

  async function getOpenTicketByUser(guildId, userId) {
    await guildState.ensure(guildId);
    return findOpenTicket(guildState, guildId, userId);
  }

  async function getOpenTicketCount(guildId) {
    await guildState.ensure(guildId);
    const guild = guildState.snapshot(guildId);
    return Object.values(guild?.tickets ?? {}).filter((ticket) => ticket.status === "open").length;
  }

  async function isBotTicketChannel(guildId, channelId) {
    await guildState.ensure(guildId);
    const ticket = getTicketRecord(guildState, guildId, channelId);
    return Boolean(ticket && ticket.status === "open" && ticket.source === "bot");
  }

  async function syncBoard(guildId) {
    const guild = await context.client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
      return null;
    }

    const settings = await getSettings(guildId);
    if (settings.enabled === false) {
      return null;
    }
    const channel = await resolveTextChannel(guild, settings.board.channelId);
    if (!channel) {
      return null;
    }

    const payload = buildTicketBoardPayload(guild.name, settings, await getOpenTicketCount(guildId));
    const storedMessageId = settings.board.messageId || "";

    if (storedMessageId) {
      const existing = await channel.messages.fetch(storedMessageId).catch(() => null);
      if (existing) {
        await existing.edit(payload).catch(() => null);
        return existing;
      }
    }

    const message = await channel.send(payload).catch(() => null);
    if (!message) {
      return null;
    }

    await guildState.patch(guildId, (guildStateValue) => {
      guildStateValue.settings.ticket ??= {};
      guildStateValue.settings.ticket.board ??= {};
      guildStateValue.settings.ticket.board.channelId = channel.id;
      guildStateValue.settings.ticket.board.messageId = message.id;
      return guildStateValue.settings.ticket.board;
    });

    return message;
  }

  async function openTicket({ guild, member, categoryId, answers = [], requestedBy = null }) {
    const settings = await getSettings(guild.id);
    if (settings.enabled === false) {
      throw new Error("현재 티켓 기능이 꺼져 있습니다.");
    }
    const category = settings.categories.find((entry) => entry.id === categoryId)
      || (!settings.categories.length ? { id: "default", label: "일반 문의", serverCategoryId: "", questions: [] } : null);
    if (!category) {
      throw new Error("선택한 티켓 카테고리를 찾을 수 없습니다.");
    }

    const existing = await getOpenTicketByUser(guild.id, member.id);
    if (existing) {
      const existingChannel = await guild.channels.fetch(existing.channelId).catch(() => null);
      if (existingChannel) {
        return { channel: existingChannel, existing: true, ticket: existing };
      }
    }

    let ticketNumber = 0;
    await guildState.patch(guild.id, (guildStateValue) => {
      const existingNumbers = Object.values(guildStateValue.tickets || {})
        .map((ticket) => Number(ticket.ticketNumber) || 0);
      const currentSequence = Number(guildStateValue.ticketSequence) || 0;
      ticketNumber = Math.max(currentSequence, ...existingNumbers, 0) + 1;
      guildStateValue.ticketSequence = ticketNumber;
      return guildStateValue;
    });

    const channelName = `ticket-${String(ticketNumber).padStart(4, "0")}`;
    const parentId = category.serverCategoryId || null;
    const botMemberId = guild.members.me?.id || context.client.user.id;

    const channel = await guild.channels.create({
      name: channelName,
      type: ChannelType.GuildText,
      parent: parentId,
      topic: `티켓 요청자: ${member.user.tag} / 카테고리: ${category.label}`,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          deny: [PermissionFlagsBits.ViewChannel]
        },
        {
          id: member.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.AttachFiles,
            PermissionFlagsBits.EmbedLinks
          ]
        },
        {
          id: botMemberId,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageChannels,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.ReadMessageHistory,
            PermissionFlagsBits.EmbedLinks,
            PermissionFlagsBits.AttachFiles
          ]
        }
      ]
    });

    const requester = {
      id: member.id,
      tag: member.user.tag,
      mention: `<@${member.id}>`
    };

    const ticketRecord = {
      channelId: channel.id,
      ticketNumber,
      categoryId: category.id,
      categoryLabel: category.label,
      userId: member.id,
      userTag: member.user.tag,
      userMention: requester.mention,
      requestedById: requestedBy?.id || member.id,
      requestedByTag: requestedBy?.user?.tag || member.user.tag,
      answers,
      createdAt: new Date().toISOString(),
      status: "open",
      source: "bot",
      closingAt: null,
      closedAt: null,
      closedById: null,
      closedByTag: null
    };

    await guildState.patch(guild.id, (guildStateValue) => {
      guildStateValue.tickets[channel.id] = ticketRecord;
      return ticketRecord;
    });

    const payload = buildTicketChannelPayload({
      guildName: guild.name,
      requester,
      category,
      answers,
      channelId: channel.id,
      createdAt: ticketRecord.createdAt
    });

    await channel.send(payload);
    await syncBoard(guild.id).catch(() => null);

    return { channel, existing: false, ticket: ticketRecord };
  }

  async function beginClosePrompt({ guild, channel, requestedBy, ephemeral = true }) {
    const ticket = await guildState.ensure(guild.id).then(() => getTicketRecord(guildState, guild.id, channel.id));
    if (!ticket || ticket.status !== "open") {
      throw new Error("열려 있는 봇 티켓이 아닙니다.");
    }

    const settings = await getSettings(guild.id);
    if (settings.enabled === false) {
      throw new Error("현재 티켓 기능이 꺼져 있습니다.");
    }

    if (!requestedBy?.permissions?.has?.(PermissionFlagsBits.Administrator)) {
      throw new Error("관리자만 티켓을 닫을 수 있습니다.");
    }

    return buildTicketClosePromptPayload({
      channelName: channel.id,
      requestedByTag: requestedBy.user?.tag || requestedBy.tag || "관리자",
      ephemeral
    });
  }

  async function confirmClose({ guild, channel, closedBy }) {
    const ticket = await guildState.ensure(guild.id).then(() => getTicketRecord(guildState, guild.id, channel.id));
    if (!ticket || ticket.status !== "open") {
      throw new Error("열려 있는 봇 티켓이 아닙니다.");
    }

    const settings = await getSettings(guild.id);
    if (settings.enabled === false) {
      throw new Error("현재 티켓 기능이 꺼져 있습니다.");
    }

    if (!closedBy?.permissions?.has?.(PermissionFlagsBits.Administrator)) {
      throw new Error("관리자만 티켓을 닫을 수 있습니다.");
    }

    const closingAt = new Date().toISOString();
    await guildState.patch(guild.id, (guildStateValue) => {
      guildStateValue.tickets[channel.id] = {
        ...ticket,
        status: "closing",
        closingAt,
        closedById: closedBy.id,
        closedByTag: closedBy.user?.tag || closedBy.tag || ""
      };
      return guildStateValue.tickets[channel.id];
    });

    await channel.permissionOverwrites.edit(ticket.userId, {
      SendMessages: false,
      ViewChannel: true,
      ReadMessageHistory: true
    }).catch(() => null);

    await channel.send(buildTicketClosedNoticePayload({ channelId: channel.id })).catch(() => null);

    const ticketNumber = Number(ticket.ticketNumber);
    const closedName = Number.isInteger(ticketNumber) && ticketNumber > 0
      ? `closed-${String(ticketNumber).padStart(4, "0")}`
      : slugifyDiscordName(`closed-${channel.name.replace(/^ticket-/, "")}`, channel.name);
    await channel.edit({ name: closedName }).catch(() => null);

    await guildState.patch(guild.id, (guildStateValue) => {
      guildStateValue.tickets[channel.id] = {
        ...guildStateValue.tickets[channel.id],
        status: "closed",
        closedAt: new Date().toISOString()
      };
      return guildStateValue.tickets[channel.id];
    });

    await syncBoard(guild.id).catch(() => null);
    return ticket;
  }

  async function reopenTicket({ guild, channel, reopenedBy }) {
    const ticket = await guildState.ensure(guild.id).then(() => getTicketRecord(guildState, guild.id, channel.id));
    if (!ticket || ticket.status !== "closed") throw new Error("종료된 봇 티켓이 아닙니다.");
    if (!reopenedBy?.permissions?.has?.(PermissionFlagsBits.Administrator)) throw new Error("관리자만 티켓을 재개할 수 있습니다.");

    await channel.permissionOverwrites.edit(ticket.userId, {
      SendMessages: true,
      ViewChannel: true,
      ReadMessageHistory: true
    }).catch(() => null);
    const number = Number(ticket.ticketNumber);
    const name = Number.isInteger(number) && number > 0 ? `ticket-${String(number).padStart(4, "0")}` : channel.name.replace(/^closed-/, "ticket-");
    await channel.edit({ name }).catch(() => null);
    await guildState.patch(guild.id, (guildStateValue) => {
      guildStateValue.tickets[channel.id] = { ...guildStateValue.tickets[channel.id], status: "open", closingAt: null, closedAt: null, closedById: null, closedByTag: null };
      return guildStateValue.tickets[channel.id];
    });
    await syncBoard(guild.id).catch(() => null);
    return guildState.snapshot(guild.id).tickets[channel.id];
  }

  async function deleteTicket({ guild, channel, deletedBy }) {
    const ticket = await guildState.ensure(guild.id).then(() => getTicketRecord(guildState, guild.id, channel.id));
    if (!ticket || !["open", "closed"].includes(ticket.status)) throw new Error("삭제할 수 있는 봇 티켓이 아닙니다.");
    if (!deletedBy?.permissions?.has?.(PermissionFlagsBits.Administrator)) throw new Error("관리자만 티켓을 삭제할 수 있습니다.");
    if (pendingDeletionTimers.has(channel.id)) throw new Error("이미 티켓 삭제가 예약되어 있습니다.");

    const requestedAt = new Date().toISOString();
    await guildState.patch(guild.id, (guildStateValue) => {
      guildStateValue.tickets[channel.id] = {
        ...guildStateValue.tickets[channel.id],
        status: "closed",
        deletePending: true,
        deleteRequestedAt: requestedAt,
        deleteRequestedById: deletedBy.id,
        deleteRequestedByTag: deletedBy.user?.tag || deletedBy.tag || ""
      };
      return guildStateValue.tickets[channel.id];
    });

    await syncBoard(guild.id).catch(() => null);
    const timer = setTimeout(async () => {
      pendingDeletionTimers.delete(channel.id);
      const current = await guildState.ensure(guild.id).then(() => getTicketRecord(guildState, guild.id, channel.id));
      if (!current?.deletePending) return;
      await channel.delete(`티켓 삭제: ${deletedBy.user?.tag || deletedBy.tag || deletedBy.id}`).catch(() => null);
      await context.services.notes.deleteNotesByTicket(guild.id, channel.id).catch(() => null);
    }, 10000);
    pendingDeletionTimers.set(channel.id, timer);
    return true;
  }

  async function handleMessage(message) {
    if (!message.guild || message.author.bot || !message.channel?.id) return false;
    const ticket = await guildState.ensure(message.guild.id).then(() => getTicketRecord(guildState, message.guild.id, message.channel.id));
    if (!ticket?.deletePending) return false;
    const member = message.member ?? await message.guild.members.fetch(message.author.id).catch(() => null);
    if (!member?.permissions?.has?.(PermissionFlagsBits.Administrator)) return false;

    const timer = pendingDeletionTimers.get(message.channel.id);
    if (timer) clearTimeout(timer);
    pendingDeletionTimers.delete(message.channel.id);
    await guildState.patch(message.guild.id, (guildStateValue) => {
      guildStateValue.tickets[message.channel.id] = {
        ...guildStateValue.tickets[message.channel.id],
        deletePending: false,
        deleteCancelledAt: new Date().toISOString(),
        deleteCancelledById: member.id,
        deleteCancelledByTag: member.user?.tag || member.tag || ""
      };
      return guildStateValue.tickets[message.channel.id];
    });
    await message.channel.send({ content: "관리자 메시지가 확인되어 티켓 삭제가 취소되었습니다. 이 채널은 유지됩니다." }).catch(() => null);
    return true;
  }

  async function listTicketNotes(guildId, channelId) {
    return context.services.notes.listNotes(guildId, channelId);
  }

  async function cancelClosePrompt() {
    return buildTicketCancelNoticePayload();
  }

  async function handleCloseShortcut(message) {
    const content = String(message.content || "").trim();
    if (!content.startsWith("!티켓닫기")) {
      return false;
    }

    if (!message.guild || !message.channel?.isTextBased?.()) {
      return false;
    }

    const ticket = await guildState.ensure(message.guild.id).then(() => getTicketRecord(guildState, message.guild.id, message.channel.id));
    if (!ticket || ticket.status !== "open") {
      return false;
    }

    const settings = await getSettings(message.guild.id);
    if (settings.enabled === false) {
      return false;
    }

    if (!message.member?.permissions?.has?.(PermissionFlagsBits.Administrator)) {
      await message.reply({ content: "관리자만 티켓을 닫을 수 있습니다." }).catch(() => null);
      return true;
    }

    await confirmClose({ guild: message.guild, channel: message.channel, closedBy: message.member });
    return true;
  }

  async function buildCategoryMenu(guildId) {
    const settings = await getSettings(guildId);
    if (settings.enabled === false) {
      return {
        content: "현재 티켓 기능이 꺼져 있습니다.",
        ephemeral: true
      };
    }
    return buildTicketCategoryMenuPayload(settings);
  }

  async function buildModalForCategory(guildId, categoryId) {
    const category = await getCategory(guildId, categoryId);
    if (!category) {
      throw new Error("선택한 티켓 카테고리를 찾을 수 없습니다.");
    }

    return buildTicketQuestionModal(category);
  }

  async function openTicketFromModal(interaction, categoryId) {
    const guild = interaction.guild;
    if (!guild) {
      throw new Error("서버에서만 사용할 수 있습니다.");
    }

    const category = await getCategory(guild.id, categoryId);
    if (!category) {
      throw new Error("선택한 티켓 카테고리를 찾을 수 없습니다.");
    }

    const answers = buildTicketAnswersFromInteraction(interaction, category);
    return openTicket({
      guild,
      member: interaction.member,
      categoryId: category.id,
      answers,
      requestedBy: interaction.member
    });
  }

  return {
    getSettings,
    getCategory,
    getOpenTicketByUser,
    getOpenTicketCount,
    isBotTicketChannel,
    syncBoard,
    openTicket,
    beginClosePrompt,
    confirmClose,
    reopenTicket,
    deleteTicket,
    handleMessage,
    listTicketNotes,
    cancelClosePrompt,
    handleCloseShortcut,
    buildCategoryMenu,
    buildModalForCategory,
    openTicketFromModal
  };
}
