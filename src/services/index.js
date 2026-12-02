import { createGuildStateService } from "./guildState.js";
import { createSettingsService } from "./settingsService.js";
import { createNotesService } from "./notesService.js";
import { createPunishmentsService } from "./punishmentsService.js";
import { createModerationService } from "./moderationService.js";
import { createTicketService } from "./ticketService.js";
import { createPollService } from "./pollService.js";
import { createTempChannelService } from "./tempChannelService.js";
import { createServerInfoService } from "./serverInfoService.js";
import { createLogService } from "./logService.js";
import { createHoneypotService } from "./honeypotService.js";
import { createAssignmentService } from "./assignmentService.js";
import { createMessageLogService } from "./messageLogService.js";
import { createStaffService } from "./staffService.js";
import { createLicenseService } from "./licenseService.js";
import { createPartnerService } from "./partnerService.js";
import { createOverviewChannelService } from "./overviewChannelService.js";
import { createEmbedService } from "./embedService.js";
import { createEventService } from "./eventService.js";
import { applyAllNicknames, randomizeNicknames, restoreNicknames, applyNickname, getBotManagedRoles } from "./nicknameService.js";
import { createShopService } from "./shopService.js";
import { createServerAuditLogService } from "./serverAuditLogService.js";
import { createBoostService } from "./boostService.js";
import { createExchangeService } from "./exchangeService.js";
import { createCloneService } from "./cloneService.js";
import { createEmojiService } from "./emojiService.js";
import { createSoundboardService } from "./soundboardService.js";
import { createStickerService } from "./stickerService.js";
import { createInviteTrackerService } from "./inviteTrackerService.js";
import { createPurchaseFeedbackService } from "./purchaseFeedbackService.js";
import { createNoticeDmService } from "./noticeDmService.js";
import { createTtsService } from "./ttsService.js";
import { createMusicService } from "./musicService.js";

import { createAdminControlService } from "./adminControlService.js";

export function createServices(context) {
  const guildState = createGuildStateService(context);

  return {
    guildState,
    settings: createSettingsService(context, guildState),
    notes: createNotesService(context, guildState),
    punishments: createPunishmentsService(context, guildState),
    logs: createLogService(context, guildState),
    moderation: createModerationService(context, guildState),
    tickets: createTicketService(context, guildState),
    polls: createPollService(context, guildState),
    tempChannels: createTempChannelService(context, guildState),
    serverInfo: createServerInfoService(context, guildState),
    honeypot: createHoneypotService(context, guildState),
    assignment: createAssignmentService(context, guildState),
    messageLogs: createMessageLogService(context),
    staff: createStaffService(context, guildState),
    licenses: createLicenseService(),
    partners: createPartnerService(context),
    overviewChannels: createOverviewChannelService(context),
    embeds: createEmbedService(context),
    events: createEventService(context, guildState),
    nicknames: { applyAllNicknames, randomizeNicknames, restoreNicknames, applyNickname, getBotManagedRoles },
        shop: createShopService(context),
    purchaseFeedback: createPurchaseFeedbackService(context, guildState),
    noticeDm: createNoticeDmService(context),
    tts: createTtsService(context),
    music: createMusicService(context),
    serverAuditLogs: createServerAuditLogService(context),
    boost: createBoostService(context, guildState),
    exchange: createExchangeService(),
    cloner: createCloneService(),
    emojis: createEmojiService(context),
    stickers: createStickerService(context),
    invites: createInviteTrackerService(),
    soundboards: createSoundboardService(context),
    adminControl: createAdminControlService()
  };
}
