import express from "express";
import { buildDashboardViewModel, getDashboardSections } from "../lib/dashboardData.js";
import { getAccessMessage, getAllowedGuild, resolveDashboardAccess, resolveRequestAccess } from "../lib/dashboardAccess.js";
import { getPlanDefinition, PLAN_DEFINITIONS, PLAN_LABELS, PLAN_TAB_LABELS } from "../../src/config/plans.js";
import { commandMap } from "../../src/bot/commands/index.js";
import { commandFeature } from "../../src/bot/interactions/slash.js";
import { formatDurationMinutes, storedDurationToMinutes } from "../../src/shared/duration.js";

function formatDurationInput(value, storageUnit) {
  return formatDurationMinutes(storedDurationToMinutes(value, storageUnit));
}

function getActiveLicenseId(req) {
  return req.session?.activeLicenseId || "";
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    if (!req.session || typeof req.session.save !== "function") return resolve();
    req.session.save((error) => (error ? reject(error) : resolve()));
  });
}

function renderActivation(res, context, message = "", extra = {}) {
  return res.render("activation", {
    title: "VC Service 시작하기",
    botName: context.config.botName,
    message,
    currentUser: res.locals.currentUser,
    managedGuilds: [],
    selectedGuildId: "",
    ...extra
  });
}

async function getManagedGuilds(req, context) {
  const accessToken = req.user?.accessToken;
  if (!accessToken) return [];

  const response = await fetch("https://discord.com/api/v10/users/@me/guilds", {
    headers: { Authorization: `Bearer ${accessToken}` }
  }).catch(() => null);
  if (!response?.ok) return [];

  const guilds = await response.json().catch(() => []);
  if (!Array.isArray(guilds)) return [];

  return Promise.all(guilds
    .filter((guild) => {
      try {
        return guild?.owner || (BigInt(String(guild.permissions || "0")) & 0x8n) === 0x8n;
      } catch {
        return false;
      }
    })
    .map(async (guild) => {
      const botGuild = await context.client.guilds.fetch(String(guild.id)).catch(() => null);
      const botPresent = Boolean(botGuild);
      const license = botPresent ? await context.services.licenses.getActiveByGuild(String(guild.id)).catch(() => null) : null;
      return {
        id: String(guild.id),
        name: guild.name || "이름 없는 서버",
        iconUrl: guild.icon
          ? `https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.${String(guild.icon).startsWith("a_") ? "gif" : "png"}?size=128`
          : "https://cdn.discordapp.com/embed/avatars/0.png",
        botPresent,
        licenseActive: Boolean(license)
      };
    }));
}

export function createIndexRouter(context) {
  const router = express.Router();

  const buildGuideData = () => {
    const permissionLabels = {
      administrator: "Administrator",
      manageGuild: "서버 관리 또는 Administrator",
      manageChannels: "채널 관리 또는 Administrator",
      manageExpressions: "표현식 관리 권한",
      conditional: "명령어별 조건 적용",
      public: "전체 사용자"
    };
    const permissions = {
      save: "administrator", savednotes: "administrator", clear: "administrator", punishments: "conditional",
      tempvoice: "administrator", staff: "administrator", honeypotban: "administrator", honeypotkick: "administrator",
      exithoneypot: "administrator", nickapply: "administrator", nickrandom: "administrator", nickinit: "administrator",
      booston: "manageGuild", boostoff: "manageGuild", 복제: "manageChannels", 카테고리삭제: "manageChannels",
      이모지스틸: "manageExpressions", 이모지삭제: "manageExpressions", 사운드스틸: "manageExpressions",
      사운드삭제: "manageExpressions", 캐시지급: "administrator", partnermsg: "administrator", 계좌설정: "administrator",
      securout: "administrator", securin: "administrator", 역할지급채널: "manageGuild"
    };
    const dashboardFeatureDetails = [
      ["overview", "개요", "서버 현황과 전체 인원·봇·관리자·활성 투표·임시 음성채널 상태를 한눈에 확인합니다."],
      ["administrators", "관리자", "관리자 계정 상태와 출퇴근 현황, 서버 관리에 필요한 운영 정보를 관리합니다."],
      ["welcome", "환영", "신규 멤버 입장 시 채널과 DM으로 보낼 환영 메시지, 제목, 색상과 변수 사용을 설정합니다."],
      ["ticket", "티켓", "티켓 카테고리·질문·저장 메모와 문의 채널 운영 방식을 관리합니다."],
      ["security", "보안", "레이드 방지, 도배·욕설·초대 링크 대응과 타임아웃 및 보안 로그 설정을 관리합니다."],
      ["assignment", "할당", "역할지급채널 명령어로 현재 채널의 메시지 작성자에게 역할을 자동 지급합니다."],
      ["voice", "음성", "임시 음성채널 카테고리, 채널 이름, 최대 인원 등 음성채널 생성 규칙을 관리합니다."],
      ["embed", "임베드", "Components V2 공지 메시지, 채널·웹훅 전송, 이미지·푸터·예약 전송을 설정합니다."],
      ["polls", "투표", "투표 생성, 자유 입력, 결과 공개 범위, 만료일, 실시간 투표 로그와 진행 중인 투표를 관리합니다."],
      ["logs", "로그", "서버 변경·메시지·채널·역할 지급·제재 등 서버 로그를 통합 채널과 항목별로 설정합니다."],
            ["partner", "파트너 자동화", "파트너 신청·승인 채널, 파트너 채널, 홍보 웹훅과 상단배너 라이선스를 관리합니다."],

      ["nickname", "닉네임", "역할별 닉네임 접두사·접미사 규칙과 역할 획득 시 적용되는 닉네임 기능을 설정합니다."],
      ["shop", "상점", "캐시 보상, 상품 재고·구매, 도박, 상점 임베드와 생일 보상을 관리합니다."],
      ["events", "이벤트", "이벤트를 게시하고 참가자를 추첨해 당첨 결과와 상품을 안내합니다."],
      ["purchaseFeedback", "구매로그 및 후기 자동화", "구매 정보를 기록하고 DM으로 후기를 받아 후기 채널에 자동 게시합니다."],
      ["noticeDm", "공지 DM", "웹사이트에서 1회성 봇 토큰과 공지 내용을 입력해 현재 서버 구성원에게 공지 DM을 전송합니다."]

    ].map(([id, label, description]) => ({
      id,
      label,
      description,
      plans: PLAN_DEFINITIONS.filter((plan) => plan.tabs.includes(id)).map((plan) => plan.label)
    }));
    const includesGuideFeature = (plan, featureId) => plan.tabs.includes(featureId) || (plan.id === "pro" && featureId === "noticeDm");
    const commands = [...commandMap.entries()].map(([name, command]) => {
      const feature = commandFeature(name);
      const planIds = PLAN_DEFINITIONS
        .filter((plan) => !feature || includesGuideFeature(plan, feature))
        .map((plan) => plan.id);
      return {
        name,
        description: command.data.toJSON().description || "서버 기능을 실행합니다.",
        feature: feature ? (PLAN_TAB_LABELS[feature] || feature) : "공통",
        permission: permissionLabels[permissions[name] || "public"],
        planIds,
        plans: PLAN_DEFINITIONS.filter((plan) => planIds.includes(plan.id)).map((plan) => plan.label)
      };
    });
    const planMeta = {
      free: {
        price: "무료",
        audience: "서버를 처음 시작하고 기본 운영을 원하는 분들을 위한 플랜",
        subtitle: "기본 서버 기능을 갖추는 단계",
        guideDescription: "Free는 소규모 서버가 기본적인 운영을 시작하기 위한 플랜입니다. 관리자와 역할을 관리하고, 음성채널·임베드·투표·허니팟 같은 핵심 기능을 사용할 수 있습니다. 다만 자동화보다는 필요할 때 직접 실행하는 기본 도구 모음에 가깝습니다."
      },
      standard: {
        price: "₩10,000",
        audience: "서버를 간단하고 체계적으로 관리하려는 분들을 위한 플랜",
        subtitle: "반복적인 서버 관리 업무를 자동화하는 단계",
        guideDescription: "Standard는 서버 운영자가 반복적으로 처리하던 업무를 자동화하기 위한 플랜입니다. 환영 메시지, 티켓, 통합 로그와 닉네임 관리로 신규 유저 응대와 문의·관리 업무를 체계화할 수 있습니다."
      },
      pro: {
        price: "₩30,000",
        audience: "서버의 모든 기능과 확장 운영을 원하는 분들을 위한 플랜",
        subtitle: "보안·이벤트·파트너·상점·구매후기를 통합하는 최상위 단계",
        guideDescription: "Pro는 Discord 서버 운영에 필요한 모든 기능을 하나의 운영 플랫폼으로 통합하는 플랜입니다. 레이드 방지, 초대 링크 제어, 제재 관련 관리와 이벤트 기능에 더해 파트너 웹훅, 홍보 메시지 자동 전송 및 상단 배너 운영을 지원합니다. 또한 상점 임베드, 상품, 캐시 지급, 출석 보상과 생일 보상으로 유저 활동을 보상하고 커뮤니티 운영을 확장할 수 있습니다. 구매로그를 남긴 뒤 대상 유저에게 DM으로 후기를 요청하고, 받은 후기를 지정 채널에 자동 게시할 수도 있습니다."
      }
    };
    const cardFeatureLabels = {
      free: [
        "기본 관리자 도구를 바로 사용",
        "역할 관리를 손쉽게 설정",
        "임시 음성 채널을 생성",
        "허니팟으로 서버를 보호"
      ],
      standard: [
        "신규 유저를 자동으로 환영",
        "티켓으로 문의를 체계적으로 관리",
        "서버 활동 로그를 한곳에서 확인",
        "역할별 닉네임을 자동으로 관리"
      ],
      pro: [
        "보안 규칙으로 서버를 안전하게 운영",
        "이벤트를 만들고 참여를 관리",
        "파트너 신청과 홍보를 자동화",
        "상점과 캐시로 활동을 보상",
        "구매로그와 후기를 자동으로 관리"
      ]
    };
    const planCards = PLAN_DEFINITIONS.map((plan, index) => {
      const previousTabs = new Set(PLAN_DEFINITIONS[index - 1]?.tabs || []);
      const addedFeatures = dashboardFeatureDetails.filter((feature) => includesGuideFeature(plan, feature.id) && !previousTabs.has(feature.id));
      const addedFeatureLabels = new Set(addedFeatures.map((feature) => feature.label));
      const addedCommands = commands.filter((command) => addedFeatureLabels.has(command.feature)).map((command) => `/${command.name}`);
      return {
        ...plan,
        slug: plan.id,
        price: planMeta[plan.id]?.price || "가격 미정",
        audience: planMeta[plan.id]?.audience || "서버 운영을 위한 플랜",
        subtitle: planMeta[plan.id]?.subtitle || plan.description,
        guideDescription: planMeta[plan.id]?.guideDescription || plan.description,
        tabLabels: plan.tabs.map((tab) => PLAN_TAB_LABELS[tab] || tab),
        cardFeatures: cardFeatureLabels[plan.id] || [],
        availableFeatures: dashboardFeatureDetails.filter((feature) => includesGuideFeature(plan, feature.id)),
        addedFeatures,
        addedCommands,
        searchText: [plan.label, plan.description, ...plan.tabs, ...addedFeatures.map((feature) => `${feature.label} ${feature.description}`), ...addedCommands].join(" ").toLowerCase()
      };
    });
    return { commands, dashboardFeatures: dashboardFeatureDetails, plans: planCards };
  };

  router.get("/guide", (req, res) => {
    const guide = buildGuideData();
    return res.render("guide", {
      title: `${context.config.botName} 가이드`,
      botName: context.config.botName,
      currentUser: req.user || null,
      ...guide
    });
  });

  router.get("/commands", (req, res) => {
    const guide = buildGuideData();
    return res.render("commands", {
      title: `명령어 안내 · ${context.config.botName}`,
      botName: context.config.botName,
      currentUser: req.user || null,
      commands: guide.commands,
      plans: guide.plans
    });
  });

  router.get("/guide/:planSlug", async (req, res, next) => {
    try {
      const guide = buildGuideData();
      const slug = String(req.params.planSlug || "").toLowerCase();
      const plan = guide.plans.find((item) => item.slug === slug);
      if (plan) {
        return res.render("guide-plan", {
          title: `${plan.label} 플랜 가이드 · ${context.config.botName}`,
          botName: context.config.botName,
          currentUser: req.user || null,
          plan
        });
      }
      if (!/^\d{17,20}$/.test(slug)) return res.status(404).render("404", { title: "페이지를 찾을 수 없습니다", botName: context.config.botName });
      const license = await context.services.licenses.getActiveByGuild(slug);
      if (!license) {
        return res.status(404).render("guide-server-unavailable", {
          title: "활성 라이선스를 찾을 수 없습니다",
          botName: context.config.botName,
          guildId: slug,
          currentUser: req.user || null
        });
      }
      const resolvedPlanId = getPlanDefinition(license.plan || "free").id;
      const serverPlan = guide.plans.find((item) => item.slug === resolvedPlanId) || guide.plans[0];
      if (String(req.query.plan || "").toLowerCase() !== serverPlan.slug) return res.redirect(`/guide/${slug}?plan=${serverPlan.slug}`);
      return res.render("guide-server", {
        title: `${serverPlan.label} 서버 가이드 · ${context.config.botName}`,
        botName: context.config.botName,
        currentUser: req.user || null,
        guildId: slug,
        license,
        plan: serverPlan,
        planCommands: guide.commands.filter((command) => command.plans.includes(serverPlan.label))
      });
    } catch (error) {
      return next(error);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      if (res.locals.isAuthenticated) {
        const requestedGuildId = typeof req.query.guildId === "string" ? req.query.guildId.trim() : "";
        if (requestedGuildId && req.user?.id && requestedGuildId !== String(req.session?.activeGuildId || "")) {
          const targetLicense = await context.services.licenses.getActiveByGuild(requestedGuildId).catch(() => null);
          const targetAccess = targetLicense ? await resolveDashboardAccess(context, req.user.id, requestedGuildId) : null;
          if (targetLicense && targetAccess?.allowed) {
            req.session.activeLicenseId = String(targetLicense._id);
            req.session.activeGuildId = requestedGuildId;
            await saveSession(req);
            return res.redirect("/");
          }
        }
        const sessionLicense = req.session?.activeLicenseId && req.session?.activeGuildId
          ? await context.services.licenses.getActiveById(req.session.activeLicenseId, req.session.activeGuildId)
          : null;
        const access = await resolveDashboardAccess(context, req.user?.id, sessionLicense ? req.session.activeGuildId : undefined);
        if (access.allowed) {
          const requestedSection = typeof req.query.section === "string" ? req.query.section : "";
          const availableSections = getDashboardSections(access.plan, Boolean(sessionLicense));
          const activeSection = availableSections.some((section) => section.id === requestedSection)
            ? requestedSection
            : "overview";
          const viewModel = await buildDashboardViewModel(context, access.guild, access.plan, Boolean(sessionLicense), { section: activeSection });
          const dashboardLocals = {
            ...viewModel,
            currentUser: req.user,
            managedGuilds: await getManagedGuilds(req, context),
            activeSection,
            saved: req.query.saved || "",
            issuedBannerKey: req.query.bannerKey || "",
            bannerError: req.query.bannerError || "",
            formatDurationInput
          };
          if (req.query.partial === "overview-status") {
            return res.json({ ok: true, activePollCount: (viewModel.overview.activePolls || []).length });
          }
          if (req.query.partial === "partner") {
            return res.render("partials/partner-panel", {
              ...dashboardLocals,
              panelClass: () => "panel-stack"
            });
          }
          if (req.query.partial === "polls") {
            return res.render("partials/polls-panel", {
              ...dashboardLocals,
              panelClass: () => "panel-stack"
            });
          }
          if (req.query.partial === "panel") {
            return res.render("dashboard", { ...dashboardLocals, partialOnly: true });
          }
          return res.render("dashboard", dashboardLocals);
        }
        if (access.status === 503 || access.status === 404) {
          return res.status(access.status).render("error", {
            title: "대시보드를 열 수 없습니다.",
            message: getAccessMessage(access)
          });
        }
      }

      const activeLicense = getActiveLicenseId(req)
        ? await context.services.licenses.getActiveById(getActiveLicenseId(req), req.session.activeGuildId)
        : null;
      if (!activeLicense) {
        if (req.session) {
          delete req.session.activeLicenseId;
          delete req.session.activeGuildId;
        }
        const managedGuilds = await getManagedGuilds(req, context);
        const authMessage = req.query.auth === "failed" ? "Discord 로그인에 실패했습니다. 다시 시도해 주세요." : "";
        return renderActivation(res, context, req.query.error || authMessage, {
          managedGuilds,
          selectedGuildId: typeof req.query.guildId === "string" ? req.query.guildId : ""
        });
      }

      const access = await resolveRequestAccess(context, req, req.session.activeGuildId);
      if (!access.allowed) {
        if (access.status === 401) return res.redirect("/auth/discord");
        return res.status(access.status || 403).render("error", {
          title: "대시보드에 접근할 수 없습니다.",
          message: getAccessMessage(access)
        });
      }

      const plan = getPlanDefinition(activeLicense.plan);
      const requestedSection = typeof req.query.section === "string" ? req.query.section : "";
      const availableSections = getDashboardSections(plan.id, true);
      const activeSection = availableSections.some((section) => section.id === requestedSection)
        ? requestedSection
        : "overview";
      const viewModel = await buildDashboardViewModel(context, access.guild, plan.id, true, { section: activeSection });
      if (req.query.partial === "overview-status") {
        return res.json({ ok: true, activePollCount: (viewModel.overview.activePolls || []).length });
      }
      return res.render("dashboard", {
        ...viewModel,
        currentUser: req.user,
        managedGuilds: [],
        activeSection,
        saved: req.query.saved || "",
        issuedBannerKey: req.query.bannerKey || "",
        bannerError: req.query.bannerError || "",
        formatDurationInput
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/activate", async (req, res, next) => {
    try {
      const guildId = String(req.body.guildId || "").trim();
      const licenseKey = String(req.body.licenseKey || "").trim();
      if (!/^\d{15,22}$/.test(guildId)) {
        return renderActivation(res, context, "올바른 Discord 서버 ID를 입력하세요.", {
          managedGuilds: await getManagedGuilds(req, context),
          selectedGuildId: guildId
        });
      }
      const guild = await context.client.guilds.fetch(guildId).catch(() => null);
      if (!guild) {
        return renderActivation(res, context, "봇이 해당 서버에 참여하고 있지 않습니다.", {
          managedGuilds: await getManagedGuilds(req, context),
          selectedGuildId: guildId
        });
      }
      // Re-entering an already active license is a login, not a new activation.
      // Resolve it before the available-license activation path so an existing
      // server goes straight back to its dashboard without changing its term.
      const submittedLicense = await context.services.licenses.findByKey(licenseKey);
      if (submittedLicense?.status === "active") {
        if (String(submittedLicense.assignedGuildId || "") !== guildId) {
          return renderActivation(res, context, "이 라이선스는 다른 서버에 연결되어 있습니다.", {
            managedGuilds: await getManagedGuilds(req, context),
            selectedGuildId: guildId
          });
        }
        req.session.activeLicenseId = String(submittedLicense._id);
        req.session.activeGuildId = guildId;
        await saveSession(req);
        await Promise.resolve(context.updatePresence?.()).catch(() => null);
        return res.redirect("/?section=overview");
      }

      const license = await context.services.licenses.activate(licenseKey, guildId);
      if (!license) {
        return renderActivation(res, context, "라이선스 키가 유효하지 않거나 이미 사용·폐기·만료되었습니다.", {
          managedGuilds: await getManagedGuilds(req, context),
          selectedGuildId: guildId
        });
      }
      req.session.activeLicenseId = String(license._id);
      req.session.activeGuildId = guildId;
      await saveSession(req);
      await Promise.resolve(context.updatePresence?.()).catch(() => null);
      return res.redirect("/?section=overview");
    } catch (error) {
      return next(error);
    }
  });

    const clearLicenseSession = (redirectPath = "/") => async (req, res, next) => {
    try {
      if (req.session) {
        delete req.session.activeLicenseId;
        delete req.session.activeGuildId;
      }
      await saveSession(req);
      return res.redirect(redirectPath);
    } catch (error) {
      return next(error);
    }
  };
  router.post("/license/switch", clearLicenseSession("/"));

  return router;
}
