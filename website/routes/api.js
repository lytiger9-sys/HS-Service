import express from "express";
import crypto from "node:crypto";
import { getAccessMessage, resolveRequestAccess, resolveRequestAdministrator } from "../lib/dashboardAccess.js";
import { parseTicketSettingsBody } from "../../src/shared/ticket.js";
import { canUseFeature, featureDeniedMessage, planAllowsFeatureToggle, planHasFeature } from "../../src/shared/planAccess.js";
import { durationToStoredUnit } from "../../src/shared/duration.js";
import { createDefaultGuildSettings, createDefaultGuildState } from "../../src/config/defaults.js";

function readBoolean(value) {
  if (Array.isArray(value)) return value.some((entry) => readBoolean(entry));
  return value === "on" || value === "true" || value === "1" || value === true;
}

// 체크박스가 폼 밖에 있거나 일부 브라우저/클라이언트가 필드를 생략해도
// 상세 설정 저장이 기존 enabled 상태를 false로 덮어쓰지 않게 한다.
function readOptionalBoolean(value) {
  return value === undefined ? undefined : readBoolean(value);
}

function isBlank(value) {
  if (Array.isArray(value)) return value.every((entry) => isBlank(entry));
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function readNumber(value, fallback = 0, min = -Infinity, max = Infinity) {
  if (isBlank(value)) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function readText(value, fallback = "", maxLength = 2000) {
  const text = String(value ?? "").trim();
  const resolved = text || String(fallback ?? "").trim();
  return resolved.slice(0, maxLength);
}

function readDuration(value, fallback, options) {
  return durationToStoredUnit(isBlank(value) ? fallback : value, options);
}

function readDiscordId(value) {
  const id = readText(value, "", 22);
  return /^\d{15,22}$/.test(id) ? id : "";
}

function splitLines(value, maxItems = 100, maxLength = 100) {
  return String(value ?? "")
    .split(/\r?\n|,/g)
    .map((entry) => entry.trim().slice(0, maxLength))
    .filter(Boolean)
    .slice(0, maxItems);
}

function normalizeWebhookUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    const allowedHost = url.hostname === "discord.com" || url.hostname === "discordapp.com";
    if (url.protocol !== "https:" || !allowedHost || !/^\/api\/webhooks\/\d+\/[^/]+$/.test(url.pathname)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function readHttpsUrl(value, maxLength = 500) {
  const raw = readText(value, "", maxLength);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}

function wantsJson(req) {
  return req.get("X-Requested-With") === "fetch" || req.accepts(["json", "html"]) === "json";
}

function featureForSection(section) {
  const map = { welcome: "welcome", ticket: "ticket", staff: "administrators", administrators: "administrators", security: "security", embed: "embed", notice: "embed", noticeDm: "noticeDm", polls: "polls", assignment: "assignment", voice: "voice", logs: "logs", nickname: "nickname", shop: "shop", partner: "partner", purchaseFeedback: "purchaseFeedback" };
  return map[section] || null;
}

async function requireFeature(context, guildId, feature) {
  if (!feature) return { allowed: true };
  const access = await canUseFeature(context, guildId, feature);
  return { ...access, allowed: access.featureAllowed, message: featureDeniedMessage(feature) };
}

function saveResponse(res, req, { section, message = "저장되었습니다." }) {
  const nextSection = section === "staff" ? "administrators" : section;
  if (wantsJson(req)) {
    return res.json({
      ok: true,
      section: nextSection,
      message,
      partialUrl: `/?section=${encodeURIComponent(nextSection)}`,
      partialTargets: [nextSection]
    });
  }

  return res.redirect(nextSection === "administrators" ? "/?section=administrators" : `/?section=${nextSection}`);
}

export function sectionPayload(section, body) {
  const defaults = createDefaultGuildSettings();
  const stateDefaults = createDefaultGuildState();

  if (section === "welcome") {
    return {
      welcome: {
        enabled: readOptionalBoolean(body.welcomeEnabled),
        channelId: readDiscordId(body.welcomeChannelId),
        errorChannelId: readDiscordId(body.welcomeErrorChannelId),
        embedTitle: readText(body.welcomeEmbedTitle, defaults.welcome.embedTitle, 256),
        embedDescription: readText(body.welcomeEmbedDescription, defaults.welcome.embedDescription, 4000),
        embedColor: /^#[0-9a-f]{6}$/i.test(body.welcomeEmbedColor || "") ? body.welcomeEmbedColor : defaults.welcome.embedColor,
        dmTitle: readText(body.welcomeDmTitle, defaults.welcome.dmTitle, 256),
        dmMessage: readText(body.welcomeDmMessage, defaults.welcome.dmMessage, 4000),
        dmColor: /^#[0-9a-f]{6}$/i.test(body.welcomeDmColor || "") ? body.welcomeDmColor : defaults.welcome.dmColor
      }
    };
  }

  if (section === "ticket") {
    return {
      ticket: parseTicketSettingsBody(body)
    };
  }

  if (section === "staff") {
    const autoSchedules = {};
    Object.keys(body)
      .filter((key) => key.startsWith("staffAutoEnabled_"))
      .forEach((key) => {
        const userId = key.slice("staffAutoEnabled_".length);
        if (!/^\d{15,22}$/.test(userId)) return;
        const clockIn = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(body[`staffAutoClockIn_${userId}`] || ""))
          ? String(body[`staffAutoClockIn_${userId}`])
          : "";
        const clockOut = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(body[`staffAutoClockOut_${userId}`] || ""))
          ? String(body[`staffAutoClockOut_${userId}`])
          : "";
        autoSchedules[userId] = {
          enabled: readBoolean(body[key]),
          clockIn,
          clockOut
        };
      });

    return {
      staff: {
        enabled: readOptionalBoolean(body.staffEnabled),
        channelId: readDiscordId(body.staffChannelId),
        embedTitle: readText(body.staffEmbedTitle, defaults.staff.embedTitle, 256),
        embedDescription: readText(body.staffEmbedDescription, defaults.staff.embedDescription, 4000),
        buttonLabel: readText(body.staffButtonLabel, defaults.staff.buttonLabel, 80),
        autoSchedules
      }
    };
  }

  if (section === "security") {
    return {
      security: {
        enabled: readOptionalBoolean(body.securityEnabled),
        massMentionEnabled: body.massMentionEnabled === undefined ? true : readBoolean(body.massMentionEnabled),
        spamEnabled: body.spamEnabled === undefined ? true : readBoolean(body.spamEnabled),
        profanityEnabled: body.profanityEnabled === undefined ? true : readBoolean(body.profanityEnabled),
        inviteEnabled: body.inviteEnabled === undefined ? true : readBoolean(body.inviteEnabled),
        massMentionTimeoutMinutes: readDuration(body.massMentionTimeoutMinutes, defaults.security.massMentionTimeoutMinutes, { defaultUnit: "minutes", storageUnit: "minutes", minMinutes: 0, maxMinutes: 10080, fieldLabel: "전체 멘션 타임아웃" }),
        spamTimeoutMinutes: readDuration(body.spamTimeoutMinutes, defaults.security.spamTimeoutMinutes, { defaultUnit: "minutes", storageUnit: "minutes", minMinutes: 0, maxMinutes: 10080, fieldLabel: "도배 타임아웃" }),
        profanityTimeoutMinutes: readDuration(body.profanityTimeoutMinutes, defaults.security.profanityTimeoutMinutes, { defaultUnit: "minutes", storageUnit: "minutes", minMinutes: 0, maxMinutes: 10080, fieldLabel: "욕설 타임아웃" }),
        inviteTimeoutMinutes: readDuration(body.inviteTimeoutMinutes, defaults.security.inviteTimeoutMinutes, { defaultUnit: "minutes", storageUnit: "minutes", minMinutes: 0, maxMinutes: 10080, fieldLabel: "초대 링크 타임아웃" }),
        spamRepeatThreshold: readNumber(body.spamRepeatThreshold, defaults.security.spamRepeatThreshold, 2, 100),
        profanityWords: splitLines(body.profanityWords, 200, 80),
        securityLogChannelId: readDiscordId(body.securityLogChannelId)
      }
    };
  }

  if (section === "assignment") {
    return {
      assignment: {
        enabled: readOptionalBoolean(body.assignmentEnabled),
        channelId: readDiscordId(body.assignmentChannelId),
        roleId: readDiscordId(body.assignmentRoleId)
      }
    };
  }

  if (section === "voice") {
    return {
      voice: {
        enabled: readOptionalBoolean(body.voiceEnabled),
        categoryId: readDiscordId(body.voiceCategoryId),
        defaultName: readText(body.voiceDefaultName, defaults.voice.defaultName, 100),
        maxUsers: readNumber(body.voiceMaxUsers, defaults.voice.maxUsers, 0, 99)
      }
    };
  }

  if (section === "embed" || section === "notice") {
    let fields = [];
    try {
      fields = JSON.parse(String(body.embedFields || "[]"));
    } catch {
      fields = [];
    }
    return {
      embed: {
        enabled: readOptionalBoolean(body.embedEnabled ?? body.noticeEnabled),
        mode: body.embedMode === "legacy" ? "legacy" : "components",
        channelId: readDiscordId(body.embedChannelId),
        destinationType: body.embedDestinationType === "webhook" ? "webhook" : "channel",
        webhookUrl: normalizeWebhookUrl(body.embedWebhookUrl),
        webhookName: readText(body.embedWebhookName, "", 80),
        webhookAvatarUrl: readHttpsUrl(body.embedWebhookAvatarUrl),
        title: readText(body.embedTitle, defaults.embed.title, 256),
        description: readText(body.embedDescription ?? body.noticeContent, defaults.embed.description, 4000),
        color: /^#[0-9a-f]{6}$/i.test(body.embedColor || "") ? body.embedColor : defaults.embed.color,
        footer: readText(body.embedFooter, "", 2048),
        authorName: readText(body.embedAuthorName, "", 256),
        authorUrl: readText(body.embedAuthorUrl, "", 500),
        thumbnailUrl: readText(body.embedThumbnailUrl, "", 500),
        imageUrl: readText(body.embedImageUrl, "", 500),
        fields: Array.isArray(fields) ? fields.slice(0, 25) : [],
        componentsBody: readText(body.embedComponentsBody, "", 8000),
        mentionEveryone: readBoolean(body.embedMentionEveryone),
        mentionHere: readBoolean(body.embedMentionHere),
        mentionRoleIds: splitLines(body.embedMentionRoleIds, 20, 22).filter((id) => /^\d{15,22}$/.test(id)),
        scheduleEnabled: readBoolean(body.embedScheduleEnabled),
        scheduleIntervalMinutes: readDuration(body.embedScheduleIntervalMinutes, `${defaults.embed.scheduleIntervalMinutes}분`, { defaultUnit: "days", storageUnit: "minutes", minMinutes: 1, maxMinutes: 10080, fieldLabel: "자동 전송 주기" }),
        updatedAt: new Date().toISOString()
      }
    };
  }

  if (section === "polls") {
    return {
      polls: {
        enabled: readOptionalBoolean(body.pollsEnabled),
        resultVisibility: body.pollResultVisibility === "private" ? "private" : "public",
        expirationDays: readDuration(body.pollExpirationDays, defaults.polls.expirationDays, { defaultUnit: "days", storageUnit: "days", minMinutes: 1440, maxMinutes: 365 * 1440, fieldLabel: "투표 만료 기간" }),
        voteLogChannelId: readDiscordId(body.pollVoteLogChannelId),
        draft: {
          channelId: readDiscordId(body.pollChannelId),
          question: readText(body.pollQuestion, "", 120),
          description: readText(body.pollDescription, "", 1200),
          options: splitLines(body.pollOptions, 10, 120),
          freeTextEnabled: readBoolean(body.pollFreeText)
        }
      }
    };
  }

  if (section === "logs") {
    return {
      logs: {
        enabled: readOptionalBoolean(body.logsEnabled),
        serverChannelId: readDiscordId(body.logServerChannelId),
        serverIdentityChangeEnabled: readBoolean(body.logServerIdentityChangeEnabled),
        messageChangeEnabled: readBoolean(body.logMessageChangeEnabled),
        categoryChangeEnabled: readBoolean(body.logCategoryChangeEnabled),
        channelChangeEnabled: readBoolean(body.logChannelChangeEnabled),
        roleChangeEnabled: readBoolean(body.logRoleChangeEnabled),
        moderationActionEnabled: readBoolean(body.logModerationActionEnabled)
      }
    };
  }
  if (section === "nickname") {
    const rules = {};
    const submittedRules = body.nicknameRules && typeof body.nicknameRules === "object" ? body.nicknameRules : {};
    for (const [roleId, rule] of Object.entries(submittedRules).slice(0, 250)) {
      if (!/^\d{15,22}$/.test(roleId) || !rule || typeof rule !== "object") continue;
      rules[roleId] = {
        prefix: readText(rule.prefix, "", 24),
        suffix: readText(rule.suffix, "", 24)
      };
    }
    return { nickname: { enabled: readOptionalBoolean(body.nicknameEnabled), rules } };
  }
  if (section === "shop") {
    return { shop: {
      enabled: readOptionalBoolean(body.shopEnabled),
      messageChannelId: readDiscordId(body.shopMessageChannelId),
      birthdayChannelId: readDiscordId(body.shopBirthdayChannelId),
      birthdayReward: readNumber(body.shopBirthdayReward, stateDefaults.shop.birthdayReward, 0, 1000000),
      dailyReward: readNumber(body.shopDailyReward, stateDefaults.shop.dailyReward, 0, 1000000),
      messageReward: readNumber(body.shopMessageReward, stateDefaults.shop.messageReward, 0, 1000000),
      messageThreshold: readNumber(body.shopMessageThreshold, stateDefaults.shop.messageThreshold, 1, 100000),
      gamblingEnabled: body.shopGamblingEnabled === undefined ? stateDefaults.shop.gamblingEnabled : readBoolean(body.shopGamblingEnabled),
      gamblingWinRate: readNumber(body.shopGamblingWinRate, stateDefaults.shop.gamblingWinRate, 1, 99),
      gamblingMaxBet: readNumber(body.shopGamblingMaxBet, stateDefaults.shop.gamblingMaxBet, 1, 100000000),
      embedBody: readText(body.shopEmbedBody, stateDefaults.shop.embedBody, 4000)
    } };
  }
  if (section === "purchaseFeedback") {
    return {
      purchaseFeedback: {
        enabled: readOptionalBoolean(body.purchaseFeedbackEnabled),
        logChannelId: readDiscordId(body.purchaseFeedbackLogChannelId),
        reviewChannelId: readDiscordId(body.purchaseFeedbackReviewChannelId),
        logTemplate: readText(body.purchaseFeedbackLogTemplate, defaults.purchaseFeedback.logTemplate, 4000),
        reviewTemplate: readText(body.purchaseFeedbackReviewTemplate, defaults.purchaseFeedback.reviewTemplate, 4000)
      }
    };
  }
  if (section === "noticeDm") {
    return {
      noticeDm: {
        enabled: readOptionalBoolean(body.noticeDmEnabled),
        mode: body.noticeDmMode === "message" ? "message" : "components",
        message: readText(body.noticeDmMessage, defaults.noticeDm.message, 4000),
        title: readText(body.noticeDmTitle, defaults.noticeDm.title, 256),
        description: readText(body.noticeDmComponentsBody, defaults.noticeDm.description, 4000),
        color: /^#[0-9a-f]{6}$/i.test(body.noticeDmColor || "") ? body.noticeDmColor : defaults.noticeDm.color,
        footer: readText(body.noticeDmFooter, defaults.noticeDm.footer, 2048),
        authorName: readText(body.noticeDmAuthorName, defaults.noticeDm.authorName, 256),
        authorUrl: readText(body.noticeDmAuthorUrl, defaults.noticeDm.authorUrl, 500),
        thumbnailUrl: readText(body.noticeDmThumbnailUrl, defaults.noticeDm.thumbnailUrl, 500),
        imageUrl: readText(body.noticeDmImageUrl, defaults.noticeDm.imageUrl, 500),
        componentsBody: readText(body.noticeDmComponentsBody, defaults.noticeDm.componentsBody, 8000),
        mentionRoleIds: splitLines(body.noticeDmMentionRoleIds, 20, 22).filter((id) => /^\d{15,22}$/.test(id)),
        updatedAt: new Date().toISOString()
      }
    };
  }
  if (section === "events") {
    return {
      events: {
        enabled: readOptionalBoolean(body.eventsEnabled),
          type: ["silence", "lastMessage"].includes(body.eventsType) ? "lastMessage" : "button",
        channelId: readDiscordId(body.eventsChannelId),
        name: readText(body.eventsName, defaults.events.name, 256),
        description: readText(body.eventsDescription, defaults.events.description, 4000),
        prizeName: readText(body.eventsPrizeName, defaults.events.prizeName, 256),
        prizeContent: readText(body.eventsPrizeContent, defaults.events.prizeContent, 4000),
          winnerCount: body.eventsType === "lastMessage" || body.eventsType === "silence" ? 1 : readNumber(body.eventsWinnerCount, defaults.events.winnerCount, 1, 100),
        durationHours: readDuration(body.eventsDurationHours, defaults.events.durationHours, { defaultUnit: "hours", storageUnit: "hours", minMinutes: 60, maxMinutes: 720 * 60, fieldLabel: "이벤트 기한" })
      }
    };
  }
  if (section === "partner") {
    return {
      partner: {
        enabled: readOptionalBoolean(body.partnerEnabled),
        conditionsChannelId: readDiscordId(body.partnerConditionsChannelId),
        approvalChannelId: readDiscordId(body.partnerApprovalChannelId),
        partnerCategoryId: readDiscordId(body.partnerCategoryId),
        namePrefix: readText(body.partnerNamePrefix, defaults.partner.namePrefix, 30),
        nameSuffix: readText(body.partnerNameSuffix, defaults.partner.nameSuffix, 30),
        embedTitle: readText(body.partnerEmbedTitle, defaults.partner.embedTitle, 256),
        embedDescription: readText(body.partnerEmbedDescription, defaults.partner.embedDescription, 4000),
        embedColor: /^#[0-9a-f]{6}$/i.test(body.partnerEmbedColor || "") ? body.partnerEmbedColor : defaults.partner.embedColor,
        buttonLabel: readText(body.partnerButtonLabel, defaults.partner.buttonLabel, 80),
        banner: {
          enabled: readOptionalBoolean(body.bannerEnabled),
          channelId: readDiscordId(body.bannerChannelId),
          categoryId: readDiscordId(body.bannerCategoryId),
          namePrefix: readText(body.bannerNamePrefix, defaults.partner.banner.namePrefix, 30),
          nameSuffix: readText(body.bannerNameSuffix, defaults.partner.banner.nameSuffix, 30),
          embedTitle: readText(body.bannerEmbedTitle, defaults.partner.banner.embedTitle, 256),
          embedDescription: readText(body.bannerEmbedDescription, defaults.partner.banner.embedDescription, 4000),
          embedColor: /^#[0-9a-f]{6}$/i.test(body.bannerEmbedColor || "") ? body.bannerEmbedColor : defaults.partner.banner.embedColor,
          buttonLabel: readText(body.bannerButtonLabel, defaults.partner.banner.buttonLabel, 80)
        }
      }
    };
  }
  return null;

}

export function createApiRouter(context) {
  const router = express.Router();

  router.post("/:guildId/settings/staff-schedule", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 자동 출퇴근을 설정할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "administrators");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const userId = readDiscordId(req.body.staffUserId);
      if (!userId) return res.status(400).send("관리자 계정을 찾을 수 없습니다.");
      const clockIn = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(req.body.staffAutoClockIn || "")) ? String(req.body.staffAutoClockIn) : "";
      const clockOut = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(req.body.staffAutoClockOut || "")) ? String(req.body.staffAutoClockOut) : "";
      await context.services.settings.updateSettings(guildId, {
        staff: {
          autoSchedules: {
            [userId]: {
              enabled: readBoolean(req.body.staffAutoEnabled),
              clockIn,
              clockOut
            }
          }
        }
      });
      return saveResponse(res, req, { section: "staff", message: "관리자별 자동 출퇴근 설정을 저장했습니다." });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:guildId/settings/staff-schedules", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 자동 출퇴근을 설정할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "administrators");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const autoSchedules = {};
      Object.keys(req.body)
        .filter((key) => key.startsWith("staffAutoEnabled_"))
        .forEach((key) => {
          const userId = key.slice("staffAutoEnabled_".length);
          if (!/^\d{15,22}$/.test(userId)) return;
          const clockIn = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(req.body[`staffAutoClockIn_${userId}`] || "")) ? String(req.body[`staffAutoClockIn_${userId}`]) : "";
          const clockOut = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(req.body[`staffAutoClockOut_${userId}`] || "")) ? String(req.body[`staffAutoClockOut_${userId}`]) : "";
          autoSchedules[userId] = { enabled: readBoolean(req.body[key]), clockIn, clockOut };
        });
      await context.services.settings.updateSettings(guildId, { staff: { autoSchedules } });
      return saveResponse(res, req, { section: "staff", message: "관리자 자동 출퇴근 설정을 저장했습니다." });
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:guildId/settings/:section", async (req, res, next) => {
    try {
      const { guildId, section } = req.params;
      const access = await resolveRequestAccess(context, req);
      if (!access.allowed) {
        return res.status(access.status).send(getAccessMessage(access));
      }

      if (guildId !== access.guild.id) {
        return res.status(403).send("접근할 수 없는 서버입니다.");
      }
            const featureAccess = await requireFeature(context, guildId, featureForSection(section));
      // 점검 모드로 기능이 꺼져 있어도 관리자는 설정을 저장해 다시 켤 수 있어야 한다.
      if (!featureAccess.allowed && featureAccess.reason !== "feature-ban") return res.status(403).send(featureAccess.message);
      const payload = sectionPayload(section, req.body);

      if (!payload) {
        return res.status(400).send("지원하지 않는 섹션입니다.");
      }

      if (!featureAccess.bypass && !planAllowsFeatureToggle(featureAccess.plan)) {
        const settingsKey = section === "staff" ? "staff" : section;
        const sectionSettings = payload[settingsKey];
        if (sectionSettings && sectionSettings.enabled !== undefined) {
          sectionSettings.enabled = true;
        }
      }

      await context.services.settings.updateSettings(guildId, payload);

      if (section === "staff") {
        await context.services.staff.syncStaffBoard(guildId).catch(() => null);
      }

      if (section === "partner") {
        await context.services.partners.syncConditionsMessage(guildId).catch(() => null);
        await context.services.partners.syncBannerMessage(guildId).catch(() => null);
      }

      return saveResponse(res, req, { section });

    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/embed/templates", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 임베드 템플릿을 관리할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "embed");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const name = readText(req.body.embedTemplateName, "새 임베드 템플릿", 80);
      const settings = await context.services.settings.getSettings(guildId);
      const currentTemplates = Array.isArray(settings.embed?.templates) ? settings.embed.templates : [];
      const template = {
        id: crypto.randomUUID(),
        name,
        destinationType: req.body.embedDestinationType === "webhook" ? "webhook" : "channel",
        channelId: readDiscordId(req.body.embedChannelId),
        webhookUrl: normalizeWebhookUrl(req.body.embedWebhookUrl),
        webhookName: readText(req.body.embedWebhookName, "", 80),
        webhookAvatarUrl: readHttpsUrl(req.body.embedWebhookAvatarUrl),
        scheduleEnabled: readBoolean(req.body.embedScheduleEnabled),
        scheduleIntervalMinutes: readDuration(req.body.embedScheduleIntervalMinutes, "60분", { defaultUnit: "days", storageUnit: "minutes", minMinutes: 1, maxMinutes: 10080, fieldLabel: "자동 전송 주기" }),
        title: readText(req.body.embedTitle, "", 256),
        color: /^#[0-9a-f]{6}$/i.test(req.body.embedColor || "") ? req.body.embedColor : "#1a1d23",
        componentsBody: readText(req.body.embedComponentsBody, "", 8000),
        footer: readText(req.body.embedFooter, "", 2048)
      };
      await context.services.settings.updateSettings(guildId, { embed: { templates: [template, ...currentTemplates].slice(0, 50) } });
      return wantsJson(req)
        ? res.json({ ok: true, message: "임베드 템플릿을 저장했습니다.", partialUrl: `/?section=embed`, partialTargets: ["embed"] })
        : res.redirect("/?section=embed");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "임베드 템플릿 저장에 실패했습니다." }) : next(error);
    }
  });

  router.post("/:guildId/embed/templates/:templateId/update", async (req, res, next) => {
    try {
      const { guildId, templateId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 임베드 템플릿을 관리할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "embed");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const settings = await context.services.settings.getSettings(guildId);
      const templates = Array.isArray(settings.embed?.templates) ? settings.embed.templates : [];
      const template = templates.find((entry) => String(entry.id) === String(templateId));
      if (!template) return res.status(404).json({ ok: false, message: "템플릿을 찾을 수 없습니다." });
      Object.assign(template, {
        destinationType: req.body.embedDestinationType === "webhook" ? "webhook" : "channel",
        channelId: readDiscordId(req.body.embedChannelId),
        webhookUrl: normalizeWebhookUrl(req.body.embedWebhookUrl),
        webhookName: readText(req.body.embedWebhookName, "", 80),
        webhookAvatarUrl: readHttpsUrl(req.body.embedWebhookAvatarUrl),
        scheduleEnabled: readBoolean(req.body.embedScheduleEnabled),
        scheduleIntervalMinutes: readDuration(req.body.embedScheduleIntervalMinutes, "60분", { defaultUnit: "days", storageUnit: "minutes", minMinutes: 1, maxMinutes: 10080, fieldLabel: "자동 전송 주기" }),
        title: readText(req.body.embedTitle, "", 256),
        color: /^#[0-9a-f]{6}$/i.test(req.body.embedColor || "") ? req.body.embedColor : "#1a1d23",
        componentsBody: readText(req.body.embedComponentsBody, "", 8000),
        footer: readText(req.body.embedFooter, "", 2048),
        updatedAt: new Date().toISOString()
      });
      await context.services.settings.updateSettings(guildId, { embed: { templates } });
      return wantsJson(req)
        ? res.json({ ok: true, message: "템플릿을 덮어썼습니다.", partialUrl: `/?section=embed`, partialTargets: ["embed"] })
        : res.redirect("/?section=embed");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "임베드 템플릿 덮어쓰기에 실패했습니다." }) : next(error);
    }
  });

  router.post("/:guildId/embed/templates/:templateId/rename", async (req, res, next) => {
    try {
      const { guildId, templateId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 임베드 템플릿을 관리할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "embed");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const settings = await context.services.settings.getSettings(guildId);
      const templates = Array.isArray(settings.embed?.templates) ? settings.embed.templates : [];
      const template = templates.find((entry) => String(entry.id) === String(templateId));
      if (!template) return res.status(404).json({ ok: false, message: "템플릿을 찾을 수 없습니다." });
      template.name = readText(req.body.templateName, template.name, 80);
      await context.services.settings.updateSettings(guildId, { embed: { templates } });
      return wantsJson(req) ? res.json({ ok: true, message: "템플릿 이름을 변경했습니다.", partialUrl: "/?section=embed", partialTargets: ["embed"] }) : res.redirect("/?section=embed");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "템플릿 이름 변경에 실패했습니다." }) : next(error);
    }
  });

  router.post("/:guildId/embed/templates/:templateId/delete", async (req, res, next) => {
    try {
      const { guildId, templateId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 임베드 템플릿을 관리할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "embed");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const settings = await context.services.settings.getSettings(guildId);
      const templates = (Array.isArray(settings.embed?.templates) ? settings.embed.templates : []).filter((entry) => String(entry.id) !== String(templateId));
      await context.services.settings.updateSettings(guildId, { embed: { templates } });
      return wantsJson(req) ? res.json({ ok: true, message: "임베드 템플릿을 삭제했습니다.", partialUrl: "/?section=embed", partialTargets: ["embed"] }) : res.redirect("/?section=embed");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "임베드 템플릿 삭제에 실패했습니다." }) : next(error);
    }
  });

  router.post("/:guildId/nickname/apply", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 닉네임을 적용할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "nickname");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const payload = sectionPayload("nickname", req.body);
      await context.services.settings.updateSettings(guildId, payload);
      const settings = await context.services.settings.getSettings(guildId);
      const changed = await context.services.nicknames.applyAllNicknames(access.guild, settings);
      return wantsJson(req)
        ? res.json({ ok: true, message: `닉네임 규칙을 적용했습니다. ${changed}명의 닉네임을 변경했습니다.` })
        : res.redirect("/?section=nickname&saved=1");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "닉네임 적용에 실패했습니다." }) : next(error);
    }
  });

  router.post("/:guildId/nickname/cancel", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 닉네임 적용을 취소할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "nickname");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const changed = await context.services.nicknames.restoreNicknames(access.guild);
      return wantsJson(req)
        ? res.json({ ok: true, message: `닉네임 적용을 취소했습니다. ${changed}명의 닉네임을 복구했습니다.` })
        : res.redirect("/?section=nickname&saved=1");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "닉네임 적용 취소에 실패했습니다." }) : next(error);
    }
  });

  router.post("/:guildId/events/publish", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 이벤트를 게시할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "events");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const event = await context.services.events.publish(guildId);
      return wantsJson(req) ? res.json({ ok: true, message: "이벤트를 게시했습니다.", event }) : res.redirect("/?section=events&saved=1");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "이벤트 게시에 실패했습니다." }) : res.redirect(`/?section=events&error=${encodeURIComponent(error.message)}`);
    }
  });

  router.post("/:guildId/embed/send", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAccess(context, req);
      if (!access.allowed || guildId !== access.guild.id) {
        return res.status(403).json({ ok: false, message: "접근할 수 없는 서버입니다." });
      }
      const featureAccess = await requireFeature(context, guildId, "embed");
      if (!featureAccess.allowed) return res.status(403).json({ ok: false, message: featureAccess.message });
      const body = {
        ...req.body,
        channelId: readDiscordId(req.body.embedChannelId ?? req.body.channelId),
        destinationType: req.body.embedDestinationType === "webhook" ? "webhook" : "channel",
        webhookUrl: normalizeWebhookUrl(req.body.embedWebhookUrl),
        webhookName: readText(req.body.embedWebhookName, "", 80),
        webhookAvatarUrl: readHttpsUrl(req.body.embedWebhookAvatarUrl)
      };
      const message = await context.services.embeds.sendFromBody(access.guild, body);
      return res.json({ ok: true, messageId: message.id, message: "임베드를 전송했습니다." });
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message || "임베드 전송에 실패했습니다." });
    }
  });

  router.post("/:guildId/notice-dm/send", async (req, res) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).json({ ok: false, message: "서버 관리자만 공지 DM을 보낼 수 있습니다." });
      const featureAccess = await requireFeature(context, guildId, "noticeDm");
      if (!featureAccess.allowed) return res.status(403).json({ ok: false, message: featureAccess.message });
      const settings = await context.services.settings.getSettings(guildId);
      if (settings.noticeDm?.enabled === false) return res.status(400).json({ ok: false, message: "공지 DM 기능이 현재 비활성화되어 있습니다." });
      await context.services.noticeDm.send({ guild: access.guild, token: req.body.noticeDmToken, settings: settings.noticeDm || {} });
      return res.json({ ok: true, message: "공지 DM 전송을 시작했습니다. 토큰은 저장되지 않습니다." });
    } catch (error) {
      return res.status(400).json({ ok: false, message: error.message || "공지 DM 전송을 시작하지 못했습니다." });
    }
  });

  router.post("/:guildId/shop/products", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 상품을 관리할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "shop");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const ids = Array.isArray(req.body.productId) ? req.body.productId : [req.body.productId].filter(Boolean);
      const names = Array.isArray(req.body.productName) ? req.body.productName : [req.body.productName].filter(Boolean);
      const prices = Array.isArray(req.body.productPrice) ? req.body.productPrice : [req.body.productPrice].filter(Boolean);
      const descriptions = Array.isArray(req.body.productDescription) ? req.body.productDescription : [req.body.productDescription].filter(Boolean);
      const deliveries = Array.isArray(req.body.productDelivery) ? req.body.productDelivery : [req.body.productDelivery].filter(Boolean);
      const fixedStockFlags = Array.isArray(req.body.productFixedStock) ? req.body.productFixedStock : [req.body.productFixedStock].filter(Boolean);
      const fixedStockContents = Array.isArray(req.body.productFixedStockContent) ? req.body.productFixedStockContent : [req.body.productFixedStockContent].filter(Boolean);
      const enabledIds = new Set(Array.isArray(req.body.productEnabled) ? req.body.productEnabled : [req.body.productEnabled].filter(Boolean));
      const products = names.map((name, index) => ({ id: ids[index] || "", name, price: prices[index], description: descriptions[index] || "", delivery: deliveries[index] || "", fixedStock: fixedStockFlags[index] === "on", fixedStockContent: fixedStockContents[index] || "", enabled: enabledIds.has(ids[index]) || !ids[index] }));
      await context.services.shop.saveProducts(guildId, products);
      return wantsJson(req) ? res.json({ ok: true }) : res.redirect("/?section=shop");
    } catch (error) { next(error); }
  });

  router.post("/:guildId/shop/publish", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("서버 관리자만 상점을 게시할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "shop");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const settings = await context.services.settings.getSettings(guildId);
      const sent = await context.services.shop.publish(access.guild, settings.shop?.messageChannelId);
      return wantsJson(req) ? res.json({ ok: true, messageId: sent.id }) : res.redirect("/?section=shop");
    } catch (error) { return res.status(400).send(error.message); }
  });

  async function handlePollAdminAction(req, res, action) {
    const { guildId, pollId } = req.params;
    const access = await resolveRequestAdministrator(context, req, guildId);
    if (!access.allowed) return res.status(403).send("서버 관리자만 투표를 관리할 수 있습니다.");
    const featureAccess = await requireFeature(context, guildId, "polls");
    if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
    if (action === "stop") await context.services.polls.stopPoll(guildId, pollId);
    if (action === "republish") await context.services.polls.republishPoll(guildId, pollId);
    if (action === "delete") await context.services.polls.deletePoll(guildId, pollId);
    return wantsJson(req)
      ? res.json({ ok: true, message: "투표 관리 작업을 완료했습니다." })
      : res.redirect("/?section=polls&saved=1");
  }

  router.post("/:guildId/polls/:pollId/stop", async (req, res, next) => {
    try { return await handlePollAdminAction(req, res, "stop"); } catch (error) { return next(error); }
  });
  router.post("/:guildId/polls/:pollId/republish", async (req, res, next) => {
    try { return await handlePollAdminAction(req, res, "republish"); } catch (error) { return next(error); }
  });
  router.post("/:guildId/polls/:pollId/delete", async (req, res, next) => {
    try { return await handlePollAdminAction(req, res, "delete"); } catch (error) { return next(error); }
  });

  router.post("/:guildId/reset", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAccess(context, req);
      if (!access.allowed) {
        return res.status(access.status).send(getAccessMessage(access));
      }

      if (guildId !== access.guild.id) {
        return res.status(403).send("접근할 수 없는 서버입니다.");
      }

      await context.services.guildState.reset(guildId);

      if (wantsJson(req)) {
        return res.json({ ok: true, section: "overview", message: "서버 데이터가 기본값으로 초기화되었습니다." });
      }

      return res.redirect("/?section=overview");
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/partner/:partnerId/delete", async (req, res, next) => {
    try {
      const { guildId, partnerId } = req.params;
      const access = await resolveRequestAccess(context, req);
      if (!access.allowed || guildId !== access.guild.id) return res.status(403).send("접근할 수 없는 서버입니다.");
      const featureAccess = await requireFeature(context, guildId, "partner");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      await context.services.partners.deletePartner(guildId, partnerId);
      return wantsJson(req) ? res.json({ ok: true, message: "비활성 파트너 채널을 삭제했습니다.", partialUrl: "/?partial=partner", partialTargets: ["partner-cleanup"] }) : res.redirect("/?section=partner");
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/partner/banner-license", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("발급 서버의 관리자만 배너 라이선스를 발급할 수 있습니다.");
      const serviceLicense = await context.services.licenses.getActiveByGuild(guildId);
      const isManagementGuild = String(guildId) === String(context.config.allowedGuildId);
      const issuerPlan = serviceLicense?.plan || (isManagementGuild ? "pro" : "");
      if (!serviceLicense && !isManagementGuild) {
        const message = "상단배너 라이센스 발급에는 해당 서버의 활성 서비스 라이센스가 필요합니다.";
        return wantsJson(req) ? res.status(400).json({ ok: false, message }) : res.redirect(`/?section=partner&bannerError=${encodeURIComponent(message)}`);
      }
      if (!planHasFeature(issuerPlan, "partner")) {
        const message = "현재 서비스 라이센스 플랜에서는 상단배너 라이센스를 발급할 수 없습니다.";
        return wantsJson(req) ? res.status(400).json({ ok: false, message }) : res.redirect(`/?section=partner&bannerError=${encodeURIComponent(message)}`);
      }
      const issued = await context.services.partners.issueBannerLicense(guildId, req.user.id, req.body.bannerDurationDays, issuerPlan);
      return wantsJson(req)
        ? res.json({ ok: true, key: issued.key, durationDays: issued.durationDays, message: "상단배너 라이센스를 발급했습니다.", partialUrl: "/?section=partner&partial=partner", partialTargets: ["banner-license-result", "banner-license-list"] })
        : res.redirect(`/?section=partner&bannerKey=${encodeURIComponent(issued.key)}`);
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "상단배너 라이센스 발급에 실패했습니다." }) : res.redirect(`/?section=partner&bannerError=${encodeURIComponent(error.message)}`);
    }
  });

  router.post("/:guildId/partner/banner-license/:licenseId/delete", async (req, res, next) => {
    try {
      const { guildId, licenseId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("발급 서버의 관리자만 배너 라이선스를 삭제할 수 있습니다.");
      const featureAccess = await requireFeature(context, guildId, "partner");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);
      const revoked = await context.services.licenses.revokeBanner(licenseId, guildId);
      if (!revoked) {
        const message = "이미 삭제되었거나 존재하지 않는 상단배너 라이선스입니다.";
        return wantsJson(req) ? res.status(404).json({ ok: false, message }) : res.redirect(`/?section=partner&bannerError=${encodeURIComponent(message)}`);
      }
      return wantsJson(req)
        ? res.json({ ok: true, message: "상단배너 라이선스를 삭제했습니다.", partialUrl: "/?section=partner&partial=partner", partialTargets: ["banner-license-list"] })
        : res.redirect("/?section=partner");
    } catch (error) {
      return next(error);
    }
  });

  router.post("/:guildId/partner/banner", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAdministrator(context, req, guildId);
      if (!access.allowed) return res.status(403).send("수령 서버의 관리자만 배너를 등록할 수 있습니다.");
      await context.services.partners.createBanner(guildId, {
        licenseKey: String(req.body.bannerLicenseKey || "").trim(),
        serverName: String(req.body.bannerServerName || "").trim(),
        serverLink: String(req.body.bannerServerLink || "").trim(),
        promoWebhook: String(req.body.bannerPromoWebhook || "").trim(),
        recipientUserId: req.user?.id || ""
      });
      return wantsJson(req) ? res.json({ ok: true, message: "상단배너가 생성되었습니다." }) : res.redirect("/?section=partner");
    } catch (error) {
      return wantsJson(req) ? res.status(400).json({ ok: false, message: error.message || "상단배너 생성에 실패했습니다." }) : res.redirect(`/?section=partner&bannerError=${encodeURIComponent(error.message)}`);
    }
  });

  router.post("/:guildId/ticket/publish", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAccess(context, req);
      if (!access.allowed) {
        return res.status(access.status).send(getAccessMessage(access));
      }

      if (guildId !== access.guild.id) {
        return res.status(403).send("접근할 수 없는 서버입니다.");
      }
      const featureAccess = await requireFeature(context, guildId, "ticket");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);

      const payload = sectionPayload("ticket", req.body);
      if (!payload?.ticket) return res.status(400).json({ ok: false, message: "티켓 설정을 저장할 수 없습니다." });
      await context.services.settings.updateSettings(guildId, payload);

      const message = await context.services.tickets.syncBoard(guildId);
      if (!message) {
        return res.status(400).json({
          ok: false,
          message: "티켓 게시 채널이 없거나 티켓 기능이 꺼져 있어 전송할 수 없습니다."
        });
      }

      if (wantsJson(req)) {
        return res.json({ ok: true, section: "ticket", message: "티켓 보드를 전송했습니다." });
      }

      return res.redirect("/?section=ticket");
    } catch (error) {
      next(error);
    }
  });

  router.post("/:guildId/polls", async (req, res, next) => {
    try {
      const { guildId } = req.params;
      const access = await resolveRequestAccess(context, req);
      if (!access.allowed) {
        return res.status(access.status).send(getAccessMessage(access));
      }

      if (guildId !== access.guild.id) {
        return res.status(403).send("접근할 수 없는 서버입니다.");
      }
      const featureAccess = await requireFeature(context, guildId, "polls");
      if (!featureAccess.allowed) return res.status(403).send(featureAccess.message);

      const pollChannelId = req.body.pollChannelId || "";
      if (!pollChannelId) {
        return wantsJson(req)
          ? res.status(400).json({ ok: false, message: "투표를 게시할 채널을 선택해 주세요." })
          : res.status(400).send("투표를 게시할 채널을 선택해 주세요.");
      }

      const poll = await context.services.polls.createPoll(guildId, {
        channelId: pollChannelId,
        question: req.body.pollQuestion || "",
        description: req.body.pollDescription || "",
        options: splitLines(req.body.pollOptions),
        freeTextEnabled: readBoolean(req.body.pollFreeText),
        resultVisibility: req.body.pollResultVisibility === "private" ? "private" : "public",
        expirationDays: readNumber(req.body.pollExpirationDays, 7, 1, 365),
        createdBy: req.body.createdBy || "",
        createdByTag: req.body.createdByTag || ""
      });

      if (poll.channelId) {
        await context.services.polls.publishPoll(guildId, poll.id, poll.channelId);
      }

      if (wantsJson(req)) return res.json({ ok: true, section: "polls", message: "투표를 게시했습니다." });
      return res.redirect("/?section=polls&saved=1");
    } catch (error) {
      if (wantsJson(req)) return res.status(400).json({ ok: false, message: error.message || "투표 게시에 실패했습니다." });
      return res.status(400).send(error.message || "투표 게시에 실패했습니다.");
    }
  });

  return router;
}
