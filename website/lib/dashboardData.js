import { ChannelType } from "discord.js";
import { normalizeTicketSettings } from "../../src/shared/ticket.js";
import { planHasFeature, planAllowsFeatureToggle } from "../../src/shared/planAccess.js";
import { getPlanDefinition } from "../../src/config/plans.js";
import { getBotManagedRoles } from "../../src/services/nicknameService.js";
import { formatKstDateTime } from "../../src/shared/time.js";

function formatDate(value) {
  if (!value) {
    return "없음";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return formatKstDateTime(date);
}

function channelOption(channel) {
  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    parentId: channel.parentId || "",
    label: `#${channel.name}`
  };
}

function roleOption(role) {
  return {
    id: role.id,
    name: role.name,
    color: role.hexColor,
    label: role.name
  };
}

function groupChannels(guild) {
  const channels = [...guild.channels.cache.values()];

  return {
    text: channels
      .filter((channel) => channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
      .sort((left, right) => left.position - right.position)
      .map(channelOption),
    categories: channels
      .filter((channel) => channel.type === ChannelType.GuildCategory)
      .sort((left, right) => left.position - right.position)
      .map(channelOption),
    voice: channels
      .filter((channel) => channel.type === ChannelType.GuildVoice)
      .sort((left, right) => left.position - right.position)
      .map(channelOption)
  };
}

function buildSections() {
  return [
    { id: "overview", label: "개요", description: "서버 상태" },
    { id: "administrators", label: "관리자", description: "계정 및 출퇴근" },
    { id: "welcome", label: "환영", description: "신규 멤버" },
    { id: "ticket", label: "티켓", description: "봇 전용 문의" },
    { id: "security", label: "보안", description: "차단 규칙" },
    { id: "voice", label: "음성", description: "임시 채널" },
    { id: "embed", label: "임베드", description: "임베드 및 공지" },
    { id: "polls", label: "투표", description: "버튼 투표" },
    { id: "logs", label: "로그", description: "채널 연결" },
    { id: "partner", label: "파트너", description: "제휴 신청 및 채널" },
    { id: "events", label: "이벤트", description: "이벤트 추첨 및 상품" },
    { id: "nickname", label: "닉네임", description: "역할별 이름 규칙" },
    { id: "shop", label: "상점", description: "캐시 및 상품" },
    { id: "purchaseFeedback", label: "구매로그/후기", description: "구매 안내 및 후기" },
    { id: "noticeDm", label: "공지 DM", description: "발송 임베드 설정" }
  ];
}

export function getDashboardSections(planId = "pro", licenseSession = false) {
  return [
    ...buildSections().filter((section) => planHasFeature(planId, section.id)),
    ...(licenseSession ? [{ id: "license", label: "라이선스 현황", description: "연결 상태 및 만료일" }] : [])
  ];
}

function normalizeStaffSettings(settings = {}) {
  return {
    enabled: true,
    channelId: "",
    messageId: "",
    embedTitle: "관리자 출퇴근 상태",
    embedDescription: "버튼을 눌러 출퇴근 상태를 변경합니다.",
    buttonLabel: "출퇴근",
    statuses: {},
    ...(settings || {}),
    statuses: {
      ...((settings && settings.statuses) || {})
    }
  };
}

export async function buildDashboardViewModel(context, guild, planId = "pro", licenseSession = false, { section = "overview" } = {}) {
  const needsOverview = ["overview", "administrators"].includes(section);
  const needsPolls = section === "polls";
  const needsTempChannels = false;
  const needsStalePartners = section === "partner";
  const needsShop = section === "shop";
  const needsEvents = section === "events";
  const needsLicenses = ["partner", "license"].includes(section);
  const needsOpenTickets = section === "ticket";
  const [overview, settings, notes, polls, tempChannels, stalePartners, shop, events, allLicenses, openTicketCount] = await Promise.all([
    needsOverview ? context.services.serverInfo.getDashboardSnapshot(guild) : Promise.resolve({ administrators: [] }),
    context.services.settings.getSettings(guild.id),
    Promise.resolve([]),
    needsPolls ? context.services.polls.listPolls(guild.id) : Promise.resolve([]),
    needsTempChannels ? context.services.tempChannels.listTempChannels(guild.id) : Promise.resolve([]),
    needsStalePartners ? context.services.partners.listStale(guild.id) : Promise.resolve([]),
    needsShop ? context.services.shop.getShop(guild.id) : Promise.resolve(null),
    needsEvents ? context.services.events.list(guild.id) : Promise.resolve([]),
    needsLicenses ? context.services.licenses.list() : Promise.resolve([]),
    needsOpenTickets ? context.services.tickets.getOpenTicketCount(guild.id) : Promise.resolve(0)
  ]);

  const administrators = (overview.administrators || [])
    .filter((admin) => !admin.isBot)
    .sort((left, right) => {
      const nameOrder = String(left.displayName || left.username || left.tag || "").localeCompare(String(right.displayName || right.username || right.tag || ""), "ko");
      return nameOrder || String(left.id).localeCompare(String(right.id));
    });
  const staffSettings = normalizeStaffSettings(settings.staff);
  const ticketSettings = normalizeTicketSettings(settings.ticket);
  const staffStatusMap = staffSettings.statuses || {};

  const staffMembers = administrators.map((admin) => {
    const status = staffStatusMap[admin.id] || {};
    return {
      ...admin,
      isOnDuty: Boolean(status.isOnDuty),
      statusUpdatedAt: status.updatedAt || null
    };
  });

  const staffCounts = {
    onDuty: staffMembers.filter((member) => member.isOnDuty).length,
    offDuty: staffMembers.filter((member) => !member.isOnDuty).length
  };

  const dashboardOverview = {
    ...overview,
    adminCount: administrators.length,
    administrators
  };

  const normalizedSettings = {
    ...settings,
    staff: staffSettings,
    ticket: ticketSettings,
    nickname: {
      enabled: true,
      rules: {},
      ...(settings.nickname || {})
    },
    shop: {
      enabled: true,
      messageChannelId: "",
      messageId: "",
      dailyReward: 100,
      messageReward: 10,
      messageThreshold: 20,
      gamblingEnabled: true,
      gamblingWinRate: 45,
      gamblingMaxBet: 100000,
      products: [],
      ...(shop || {}),
      products: Array.isArray(shop?.products) ? shop.products : []
    },
    purchaseFeedback: {
      enabled: true,
      logChannelId: "",
      reviewChannelId: "",
      logTemplate: "# 구매 로그\n--\n유저\n{user}\n제품명\n{product}",
      reviewTemplate: "# 구매 후기\n--\n유저\n{user}\n제품명\n{product}\n후기\n{review}",
      ...(settings.purchaseFeedback || {})
    },
    noticeDm: {
      enabled: true,
      mode: "components",
      message: "공지 내용을 입력해 주세요.",
      title: "공지 사항",
      description: "공지 내용을 입력해 주세요.",
      color: "#1a1d23",
      footer: "",
      authorName: "",
      authorUrl: "",
      thumbnailUrl: "",
      imageUrl: "",
      componentsBody: "",
      mentionEveryone: false,
      mentionHere: false,
      mentionRoleIds: [],
      updatedAt: null,
      ...(settings.noticeDm || {})
    },
    embed: {
      enabled: true,
      mode: "components",
      channelId: "",
      destinationType: "channel",
      webhookUrl: "",
      webhookName: "",
      webhookAvatarUrl: "",
      title: "서버 공지",
      description: "공지사항이 아직 설정되지 않았습니다.",
      color: "#1a1d23",
      footer: "",
      authorName: "",
      authorUrl: "",
      thumbnailUrl: "",
      imageUrl: "",
      fields: [],
      componentsBody: "",
      mentionEveryone: false,
      mentionHere: false,
      mentionRoleIds: [],
      scheduleEnabled: false,
      scheduleIntervalMinutes: 60,
      lastSentAt: null,
      ...(settings.embed || {})
    }
  };

  const groupedChannels = groupChannels(guild);
  const roles = getBotManagedRoles(guild).map(roleOption);
  const serviceLicenses = allLicenses
    .filter((license) => license.kind === "service" && String(license.assignedGuildId || "") === String(guild.id))
    .sort((left, right) => new Date(right.expiresAt || 0).getTime() - new Date(left.expiresAt || 0).getTime());
  const licenseStatus = {
    licenses: serviceLicenses,
    activeCount: serviceLicenses.filter((license) => license.status === "active").length,
    latestExpiresAt: serviceLicenses[0]?.expiresAt || null,
    latestPlan: serviceLicenses[0]?.plan || planId
  };

  return {
    botName: context.config.botName,
    guild,
    sections: getDashboardSections(planId, licenseSession),
    activeSection: "overview",
    plan: getPlanDefinition(planId),
    planId,
    allowFeatureToggle: planAllowsFeatureToggle(planId),
    overview: dashboardOverview,
    administrators,
    adminCount: administrators.length,
    settings: normalizedSettings,
    notes,
    polls,
    tempChannels,
    stalePartners,
    events,
    licenseSession,
    licenseStatus,
    bannerLicenses: allLicenses.filter((license) => license.kind === "banner" && license.status !== "revoked" && String(license.issuerGuildId || "") === String(guild.id)),
    shop: normalizedSettings.shop,
    staffMembers,
    staffCounts,
    openTicketCount,
    channels: groupedChannels,
    roles,
    formatDate,
    query: guild.id
  };
}
