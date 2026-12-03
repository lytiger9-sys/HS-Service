const sidebarTabs = Array.from(document.querySelectorAll(".sidebar-tab"));
const searchInput = document.querySelector("[data-tab-search]");
const searchResults = document.querySelector("[data-tab-search-results]");
const toast = document.querySelector("[data-save-toast]");
const forms = Array.from(document.querySelectorAll("form.settings-form, form[data-reset-form]"));
const availableTabs = new Set(sidebarTabs.map((button) => button.dataset.tab).filter(Boolean));
const defaultTab = availableTabs.has("overview") ? "overview" : sidebarTabs[0]?.dataset.tab || "";
const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const featureLabels = {
  welcome: "환영 기능 사용",
  ticket: "티켓 기능 사용",
  administrators: "관리자 기능 사용",
  staff: "관리자 기능 사용",
  assignment: "할당 기능 사용",
  voice: "음성 기능 사용",
  notice: "공지 기능 사용",
  polls: "투표 기능 사용",
  logs: "로그 기능 사용"
};

function normalizeTab(tabName) {
  return tabName && availableTabs.has(tabName) ? tabName : defaultTab;
}

let tabLoadSequence = 0;

async function navigateToTab(tabName, event = null) {
  const nextTab = normalizeTab(tabName);
  const target = sidebarTabs.find((button) => button.dataset.tab === nextTab);
  const content = document.querySelector("[data-dashboard-content]");
  if (!target?.href || !content) return;
  event?.preventDefault();
  const sequence = ++tabLoadSequence;
  const previousContent = content.innerHTML;
  const loadingLabel = target.querySelector(".nav-label")?.textContent || "탭";
  content.innerHTML = `<div class="dashboard-loading" role="status" aria-live="polite"><span class="dashboard-loading-spinner" aria-hidden="true"></span><strong>${loadingLabel} 값을 불러오는 중입니다.</strong></div>`;
  sidebarTabs.forEach((button) => button.classList.toggle("is-active", button === target));
  try {
    const url = new URL(target.href, window.location.origin);
    url.searchParams.set("partial", "panel");
    const response = await fetch(url, { headers: { "X-Requested-With": "fetch", Accept: "text/html" } });
    if (!response.ok) throw new Error("탭 데이터를 불러오지 못했습니다.");
    const html = await response.text();
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const nextContent = parsed.querySelector("[data-dashboard-content]");
    if (!nextContent) throw new Error("탭 화면을 불러오지 못했습니다.");
    if (sequence !== tabLoadSequence) return;
    content.innerHTML = nextContent.innerHTML;
    window.history.pushState({ section: nextTab }, "", target.href);
    window.initializeDashboardPanel?.(content);
    window.initializeEmbedPreview?.();
    setupPollLiveRefresh();
    setupOverviewLiveRefresh();
    window.scrollTo({ top: 0, left: 0, behavior: prefersReducedMotion ? "auto" : "smooth" });
  } catch (error) {
    if (sequence !== tabLoadSequence) return;
    content.innerHTML = `<div class="dashboard-loading dashboard-loading-error" role="alert"><strong>${error.message || "탭 데이터를 불러오지 못했습니다."}</strong><button class="ghost" type="button" data-retry-tab>다시 시도</button></div>`;
    content.querySelector("[data-retry-tab]")?.addEventListener("click", () => navigateToTab(nextTab));
  }
}

function scrollToTop() {
  window.scrollTo({
    top: 0,
    left: 0,
    behavior: prefersReducedMotion ? "auto" : "smooth"
  });
}

function activateTab(tabName, { scroll = false, persist = true } = {}) {
  const nextTab = normalizeTab(tabName);
  const currentPanelRoots = Array.from(document.querySelectorAll("[data-panel]"));

  sidebarTabs.forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tab === nextTab);
  });

  currentPanelRoots.forEach((panel) => {
    panel.classList.toggle("is-hidden", panel.dataset.panel !== nextTab);
  });

  if (scroll) {
    scrollToTop();
  }

  if (persist && window.location.hash !== `#${nextTab}`) {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#${nextTab}`);
  }

  return nextTab;
}

function collectTabMatches(query) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }

  return sidebarTabs
    .map((button) => {
      const label = button.querySelector(".nav-label")?.textContent || "";
      const description = button.querySelector(".nav-description")?.textContent || "";
      const haystack = `${label} ${description}`.toLowerCase();
      return haystack.includes(normalized) ? button : null;
    })
    .filter(Boolean);
}

function renderSearchResults(query) {
  if (!searchResults || !searchInput) {
    return;
  }

  const matches = collectTabMatches(query);
  const normalized = query.trim();

  sidebarTabs.forEach((button) => {
    const label = button.querySelector(".nav-label")?.textContent || "";
    const description = button.querySelector(".nav-description")?.textContent || "";
    const haystack = `${label} ${description}`.toLowerCase();
    const visible = !normalized || haystack.includes(normalized.toLowerCase());
    button.hidden = !visible;
  });

  searchResults.innerHTML = "";
  if (!normalized || !matches.length) {
    searchResults.hidden = true;
    return;
  }

  searchResults.hidden = false;
  matches.slice(0, 6).forEach((button) => {
    const result = document.createElement("button");
    result.type = "button";
    result.className = "sidebar-search-result";
    result.innerHTML = `<strong>${button.querySelector(".nav-label")?.textContent || ""}</strong><span>${button.querySelector(".nav-description")?.textContent || ""}</span>`;
    result.addEventListener("click", () => {
      navigateToTab(button.dataset.tab);
    });
    searchResults.appendChild(result);
  });
}

function formatDurationMinutes(minutes) {
  const value = Math.round(Number(minutes) || 0);
  if (value === 0) return "0분";
  if (value % (24 * 60) === 0) return `${value / (24 * 60)}일`;
  if (value % 60 === 0) return `${value / 60}시간`;
  return `${value}분`;
}

function normalizeDurationField(input) {
  const defaultUnit = input.dataset.durationDefaultUnit || "minutes";
  const multipliers = { minutes: 1, hours: 60, days: 24 * 60 };
  const koreanUnits = { "분": "minutes", "시간": "hours", "일": "days" };
  const match = String(input.value || "").trim().match(/^(\d+(?:\.\d+)?)\s*(분|시간|일)?$/);
  if (!match) return false;
  const unit = koreanUnits[match[2]] || defaultUnit;
  const minutes = Math.round(Number(match[1]) * multipliers[unit]);
  const minimum = Number(input.dataset.durationMinutesMin || 0);
  const maximum = Number(input.dataset.durationMinutesMax || Infinity);
  if (!Number.isFinite(minutes) || minutes < minimum || minutes > maximum) return false;
  input.value = formatDurationMinutes(minutes);
  return true;
}

window.normalizeDurationInputs = (form) => {
  form?.querySelectorAll?.("[data-duration-input]").forEach((input) => normalizeDurationField(input));
};

function setupDurationInputs(root = document) {
  root.querySelectorAll("[data-duration-input]").forEach((input) => {
    if (input.dataset.durationReady === "true") return;
    input.dataset.durationReady = "true";
    input.addEventListener("change", () => normalizeDurationField(input));
    input.addEventListener("blur", () => normalizeDurationField(input));
  });
}

function setupEventsPanel(root = document) {
  root.querySelectorAll("[data-events-type]").forEach((select) => {
    if (select.dataset.eventsReady === "true") return;
    select.dataset.eventsReady = "true";
    const help = select.closest(".field")?.querySelector("[data-events-type-help]");
    const form = select.closest("form");
    const winnerCount = form?.querySelector("[data-events-winner-count]");
    const durationLabel = form?.querySelector("[data-events-duration-label]");
    const update = () => {
      const isLastMessage = select.value === "lastMessage" || select.value === "silence";
      if (help) help.textContent = isLastMessage
        ? "설정한 채널에서 지정 시간 동안 마지막 메시지를 보내지 않은 멤버 중 1명을 추첨합니다."
        : "참가 버튼을 누른 참가자 중에서 이벤트 종료 후 당첨자를 추첨합니다.";
      if (winnerCount) {
        winnerCount.disabled = isLastMessage;
        winnerCount.value = isLastMessage ? "1" : (winnerCount.value || "1");
      }
      if (durationLabel) durationLabel.textContent = isLastMessage ? "마지막 메시지 유지 시간" : "이벤트 기한";
    };
    select.addEventListener("change", update);
    update();
  });
}

function showToast(message) {
  if (!toast) {
    return;
  }

  toast.textContent = message;
  toast.hidden = false;
  toast.classList.add("is-visible");

  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    toast.classList.remove("is-visible");
    toast.hidden = true;
  }, 2200);
}

function getSectionFromAction(form) {
  const match = String(form.action || "").match(/\/settings\/([^/?#]+)/);
  return match?.[1] || "";
}

function injectFeatureToggles() {
  const settings = window.dashboardSettings || {};
  const allowFeatureToggle = window.dashboardPlan?.allowFeatureToggle === true;

  document.querySelectorAll(".section-toggle").forEach((toggle) => {
    toggle.hidden = !allowFeatureToggle;
    toggle.setAttribute("aria-hidden", String(!allowFeatureToggle));
  });

  if (!allowFeatureToggle) {
    return;
  }

  forms.forEach((form) => {
    if (!form.classList.contains("settings-form")) {
      return;
    }

    const section = getSectionFromAction(form);
    const inputName = `${section}Enabled`;
    const externalToggle = form.id && document.querySelector(`input[form="${form.id}"][name="${inputName}"]`);
    if (!featureLabels[section] || form.elements.namedItem(inputName) || externalToggle) {
      return;
    }

    const field = document.createElement("label");
    field.className = "field toggle feature-toggle";
    field.innerHTML = `
      <input type="checkbox" name="${inputName}" ${settings?.[section]?.enabled === false ? "" : "checked"} />
      <span>${featureLabels[section]}</span>
    `;

    const formGrid = form.querySelector(".form-grid");
    if (formGrid) {
      formGrid.prepend(field);
    } else {
      form.prepend(field);
    }
  });
}

async function submitForm(form, submitter = null) {
  const hasSubmitterAction = Boolean(submitter?.hasAttribute?.("formaction"));
  const hasSubmitterMethod = Boolean(submitter?.hasAttribute?.("formmethod"));
  const action = hasSubmitterAction ? submitter.formAction : form.action;
  const method = (hasSubmitterMethod ? submitter.formMethod : (form.method || "post")).toUpperCase();
  const response = await fetch(action, {
    method,
    credentials: "same-origin",
    headers: {
      "X-Requested-With": "fetch",
      Accept: "application/json",
    },
    body: (() => {
      const data = new FormData();
      const controls = new Set([
        ...(form.elements ? Array.from(form.elements) : []),
        ...(form.id ? Array.from(document.querySelectorAll(`[form="${form.id}"]`)) : [])
      ]);
      controls.forEach((input) => {
        if (!input.name || input.disabled || input.type === "submit" || input.type === "button" || input.type === "reset") return;
        if ((input.type === "checkbox" || input.type === "radio") && !input.checked) return;
        data.append(input.name, input.value ?? "");
      });
      const toggleInputs = new Set([
        ...Array.from(form.querySelectorAll('input[type="checkbox"][name$="Enabled"]')),
        ...(form.id ? Array.from(document.querySelectorAll(`input[form="${form.id}"][type="checkbox"][name$="Enabled"]`)) : [])
      ]);
      toggleInputs.forEach((input) => {
        data.set(input.name, input.checked ? "on" : "off");
      });
      return data;
    })()
  });

  const contentType = response.headers.get("content-type") || "";
  const payload = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : null;
  if (!response.ok || !payload?.ok) {
    const serverMessage = payload?.message || (!contentType.includes("application/json") ? (await response.text().catch(() => "")) : "");
    throw new Error(serverMessage || "저장에 실패했습니다.");
  }

  return payload;
}


function setupForms() {
  // 설정 저장은 비동기 요청으로 처리하고 성공·실패를 viewport 토스트로 표시한다.
  forms.forEach((form) => {
    if (form.dataset.confirmReset === "true") {
      form.addEventListener("submit", (event) => {
        if (!window.confirm(form.dataset.confirmMessage || "서버 데이터를 초기화할까요?")) {
          event.preventDefault();
        }
      });
      return;
    }
    // 저장 제출은 전역 site-toast.js가 한 번만 가로채 비동기로 처리한다.
  });
}

function setupWelcomeComponentTools(root = document) {
  root.querySelectorAll("[data-welcome-component-tools]").forEach((tools) => {
    const targetName = tools.dataset.welcomeComponentTarget;
    const target = targetName ? root.querySelector(`[name="${targetName}"]`) : null;
    if (!target) return;
    const insert = (syntax) => {
      const current = target.value.trimEnd();
      target.value = `${current ? `${current}\n` : ""}${syntax}`;
      target.focus();
      target.setSelectionRange(target.value.length, target.value.length);
      target.dispatchEvent(new Event("input", { bubbles: true }));
    };
    tools.querySelectorAll("[data-welcome-component-insert]").forEach((button) => {
      button.addEventListener("click", () => insert(button.dataset.welcomeComponentInsert || ""));
    });
    tools.querySelectorAll("[data-variable]").forEach((button) => {
      button.addEventListener("click", () => insert(button.dataset.variable || ""));
    });
    const roleSelect = tools.querySelector("[data-welcome-component-role]");
    roleSelect?.addEventListener("change", () => {
      if (roleSelect.value) insert(`@${roleSelect.value}`);
      roleSelect.value = "";
    });
  });
}

function setupPurchaseFeedbackVariableButtons(root = document) {
  root.querySelectorAll("[data-purchase-feedback-variable-target]").forEach((tools) => {
    const targetName = tools.dataset.purchaseFeedbackVariableTarget;
    const target = targetName ? root.querySelector(`[name="${targetName}"]`) : null;
    if (!target) return;

    tools.querySelectorAll("[data-purchase-feedback-variable]").forEach((button) => {
      button.addEventListener("click", () => {
        const variable = button.dataset.purchaseFeedbackVariable || "";
        const start = Number.isInteger(target.selectionStart) ? target.selectionStart : target.value.length;
        const end = Number.isInteger(target.selectionEnd) ? target.selectionEnd : start;
        target.value = `${target.value.slice(0, start)}${variable}${target.value.slice(end)}`;
        target.focus();
        target.setSelectionRange(start + variable.length, start + variable.length);
        target.dispatchEvent(new Event("input", { bubbles: true }));
      });
    });
  });
}

function setupEmbedPanel(root = document) {
  const form = root.querySelector("[data-embed-form]");
  if (!form) return;
  const channelSelect = form.querySelector("[data-embed-channel]");
  const channelSearch = form.querySelector('[data-channel-search="embed-channel-select"]');
  const destinationSelect = form.querySelector("[data-embed-destination]");
  const channelField = form.querySelector("[data-embed-channel-field]");
  const webhookField = form.querySelector("[data-embed-webhook-field]");
  const webhookInput = form.querySelector('[name="embedWebhookUrl"]');
  const sendButton = form.querySelector("[data-embed-send]");
  const newNoticeButton = form.querySelector("[data-embed-new]");
  const overwriteButton = form.querySelector("[data-embed-template-overwrite]");
  const loadedTemplateId = form.querySelector("[data-embed-loaded-template-id]");
  const templateStatus = form.querySelector("[data-embed-template-status]");
  const modeSelect = form.querySelector("[data-embed-mode]");
  const titleInput = form.querySelector('[data-embed-preview="title"]');
  const descriptionInput = form.querySelector('[data-embed-preview="description"]');
  const previewTitle = document.querySelector("[data-embed-preview-title]");
  const previewDescription = document.querySelector("[data-embed-preview-description]");
  const previewDescriptionText = document.querySelector("[data-embed-preview-description-text]");
  const previewComponents = document.querySelector("[data-embed-preview-components]");
  const previewFooter = document.querySelector("[data-embed-preview-footer]");
  const previewComponentsCard = document.querySelector("[data-embed-preview-components-card]");
  const previewLegacyCard = document.querySelector("[data-embed-preview-legacy-card]");
  const previewCard = document.querySelector("[data-embed-preview-card]");
  const formatHelp = form.querySelector("[data-embed-format-help]");
  const componentInput = form.querySelector('[name="embedComponentsBody"]');
  const roleSelect = form.querySelector("[data-component-role]");
  const insertComponentSyntax = (syntax) => {
    if (!componentInput) return;
    const current = componentInput.value.trimEnd();
    componentInput.value = `${current ? `${current}\n` : ""}${syntax}`;
    componentInput.focus();
    componentInput.setSelectionRange(componentInput.value.length, componentInput.value.length);
    componentInput.dispatchEvent(new Event("input", { bubbles: true }));
  };

  form.querySelectorAll("[data-component-insert]").forEach((button) => {
    button.addEventListener("click", () => insertComponentSyntax(button.dataset.componentInsert || ""));
  });
  roleSelect?.addEventListener("change", () => {
    if (roleSelect.value) insertComponentSyntax(`@${roleSelect.value}`);
    roleSelect.value = "";
  });

  channelSearch?.addEventListener("input", () => {
    const query = channelSearch.value.trim().toLowerCase();
    Array.from(channelSelect?.options || []).forEach((option, index) => {
      if (index === 0) return;
      option.hidden = Boolean(query) && !option.textContent.toLowerCase().includes(query);
    });
  });
  const updatePreview = () => {
    const description = descriptionInput?.value || "";
    if (previewTitle) previewTitle.textContent = titleInput?.value || "서버 공지";
    if (previewDescription) previewDescription.textContent = description;
    if (previewDescriptionText) previewDescriptionText.textContent = description;
    if (previewFooter) previewFooter.textContent = form.querySelector('[name="embedFooter"]')?.value || "";
    if (previewCard && titleInput) previewCard.style.setProperty("--embed-preview-color", form.querySelector('[name="embedColor"]')?.value || "#1a1d23");
    if (previewComponents) {
      previewComponents.replaceChildren();
      const addPreviewText = (value, className = "discord-component-text") => {
        if (!value) return;
        const text = document.createElement("div");
        text.className = className;
        text.textContent = value;
        previewComponents.append(text);
      };
      addPreviewText(titleInput?.value ? `# ${titleInput.value}` : "", "discord-component-heading");
      addPreviewText(description, "discord-component-text");
      String(form.querySelector('[name="embedComponentsBody"]')?.value || "").split(/\r?\n/).forEach((line) => {
        const trimmed = line.trim();
                const imageMatch = trimmed.match(/^\[image\]\s+(https?:\/\/\S+)$/i);
        const thumbnailMatch = trimmed.match(/^\[thumbnail\]\s+(https?:\/\/\S+)$/i);

        
        if (trimmed === "--" || trimmed === "---" || trimmed === "___") {
          const divider = document.createElement("div");
          divider.className = "discord-component-divider";
          previewComponents.append(divider);
        } else if (imageMatch) {
          const image = document.createElement("img");
          image.className = "discord-component-image";
          image.src = imageMatch[1];
          image.alt = "Components V2 이미지 미리보기";
          previewComponents.append(image);
        } else if (thumbnailMatch) {
          const thumbnail = document.createElement("img");
          thumbnail.className = "discord-component-thumbnail";
          thumbnail.src = thumbnailMatch[1];
          thumbnail.alt = "Components V2 썸네일 미리보기";
          previewComponents.append(thumbnail);
        } else {
          const text = document.createElement("div");
          text.className = "discord-component-text";
          text.textContent = line || "\u00a0";
          previewComponents.append(text);
        }
      });
    }
  };
  titleInput?.addEventListener("input", updatePreview);
  descriptionInput?.addEventListener("input", updatePreview);
  form.querySelector('[name="embedFooter"]')?.addEventListener("input", updatePreview);
  form.querySelector('[name="embedColor"]')?.addEventListener("input", updatePreview);
  modeSelect?.addEventListener("change", () => {
    const isComponents = modeSelect.value === "components";
    form.querySelectorAll("[data-embed-format]").forEach((field) => {
      const visible = field.dataset.embedFormat === modeSelect.value;
      field.hidden = !visible;
      field.style.display = visible ? "" : "none";
      field.setAttribute("aria-hidden", String(!visible));
    });
    if (formatHelp) formatHelp.textContent = isComponents
      ? "기능 버튼을 누르거나 일반 문장을 입력하세요. --는 실선, @역할이름은 역할 멘션, [image]는 사진, [thumbnail]은 썸네지를 추가합니다."
      : "제목·설명·색상·푸터·작성자·이미지·필드로 기본 Discord 임베드를 작성합니다.";
    if (previewComponentsCard) previewComponentsCard.hidden = !isComponents;
    if (previewLegacyCard) previewLegacyCard.hidden = isComponents;
    if (previewDescriptionText) previewDescriptionText.hidden = isComponents;
    updatePreview();
  });
  modeSelect?.dispatchEvent(new Event("change"));
  form.querySelector('[name="embedComponentsBody"]')?.addEventListener("input", updatePreview);
  updatePreview();

  const updateDestinationFields = () => {
    const useWebhook = destinationSelect?.value === "webhook";
    if (channelField) {
      channelField.hidden = useWebhook;
      channelField.style.display = useWebhook ? "none" : "";
      channelField.setAttribute("aria-hidden", String(useWebhook));
    }
    if (webhookField) {
      webhookField.hidden = !useWebhook;
      webhookField.style.display = useWebhook ? "" : "none";
      webhookField.setAttribute("aria-hidden", String(!useWebhook));
    }
    if (channelSelect) channelSelect.required = !useWebhook;
    if (webhookInput) webhookInput.required = useWebhook;
  };
  destinationSelect?.addEventListener("change", updateDestinationFields);
  updateDestinationFields();

  sendButton?.addEventListener("click", async () => {
    const useWebhook = destinationSelect?.value === "webhook";
    if (useWebhook && !webhookInput?.value.trim()) {
      showToast("웹훅 링크를 입력하세요.");
      return;
    }
    if (!useWebhook && !channelSelect?.value) {
      showToast("전송할 채널을 선택하세요.");
      return;
    }
    sendButton.disabled = true;
    try {
      const data = new URLSearchParams();
      new FormData(form).forEach((value, key) => data.append(key, value));
      form.querySelectorAll('input[type="checkbox"]').forEach((input) => data.set(input.name, input.checked ? "on" : "off"));
      const response = await fetch(sendButton.dataset.sendUrl, {
        method: "POST",
        headers: { "X-Requested-With": "fetch", Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: data
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.message || "임베드 전송에 실패했습니다.");
      showToast("임베드 전송이 완료되었습니다.");
    } catch (error) {
      showToast(error.message || "임베드 전송에 실패했습니다.");
    } finally {
      sendButton.disabled = false;
    }
  });

  root.querySelectorAll("[data-embed-template]").forEach((template) => {
    const loadButton = template.querySelector("[data-embed-template-load]");
    const renameButton = template.querySelector("[data-embed-template-rename]");
    const renameInput = renameButton?.form?.querySelector('[name="templateName"]');
    loadButton?.addEventListener("click", () => {
      const setValue = (name, value) => {
        const input = form.querySelector(`[name="${name}"]`);
        if (!input) return;
        input.value = value ?? "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
      };
      const templateId = template.dataset.templateId || "";
      const templateName = template.dataset.templateName || "이름 없는 템플릿";
      form.dataset.loadedTemplateId = templateId;
      if (loadedTemplateId) loadedTemplateId.value = templateId;
      if (templateStatus) templateStatus.textContent = `불러온 템플릿: ${templateName} · 덮어쓰기는 별도 버튼으로 실행됩니다.`;
      setValue("embedDestinationType", template.dataset.templateDestination || "channel");
      setValue("embedChannelId", template.dataset.templateChannel || "");
      setValue("embedWebhookUrl", template.dataset.templateWebhook || "");
      setValue("embedWebhookName", template.dataset.templateWebhookName || "");
      setValue("embedWebhookAvatarUrl", template.dataset.templateWebhookAvatar || "");
      setValue("embedScheduleIntervalMinutes", `${template.dataset.templateScheduleInterval || 60}분`);
      setValue("embedTitle", template.dataset.templateTitle || "");
      setValue("embedColor", template.dataset.templateColor || "#1a1d23");
      setValue("embedComponentsBody", template.dataset.templateComponentsBody || "");
      setValue("embedFooter", template.dataset.templateFooter || "");
      const schedule = form.querySelector('[name="embedScheduleEnabled"]');
      if (schedule) {
        schedule.checked = template.dataset.templateScheduleEnabled === "true";
        schedule.dispatchEvent(new Event("change", { bubbles: true }));
      }
      destinationSelect?.dispatchEvent(new Event("change", { bubbles: true }));
      updatePreview();
      form.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast(`${template.dataset.templateName || "템플릿"}을(를) 불러왔습니다.`);
    });
    renameButton?.addEventListener("click", (event) => {
      const currentName = template.dataset.templateName || "";
      const nextName = window.prompt("템플릿 이름을 입력하세요.", currentName);
      if (nextName === null || !nextName.trim()) {
        event.preventDefault();
        return;
      }
      if (renameInput) renameInput.value = nextName.trim();
    });
  });

  const overwriteDialog = root.querySelector("[data-embed-overwrite-dialog]");
  const overwriteList = overwriteDialog?.querySelector("[data-embed-overwrite-list]");
  overwriteButton?.addEventListener("click", (event) => {
    event.preventDefault();
    const templates = Array.from(root.querySelectorAll("[data-embed-template]"));
    if (!templates.length) {
      showToast("저장된 템플릿이 없습니다.");
      return;
    }
    overwriteList.replaceChildren();
    templates.forEach((template) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "ghost embed-template-overwrite-option";
      option.textContent = template.dataset.templateName || "이름 없는 템플릿";
      option.addEventListener("click", () => {
        const templateId = template.dataset.templateId || "";
        overwriteButton.formAction = `/guild/${encodeURIComponent(document.body.dataset.guildId || "")}/embed/templates/${encodeURIComponent(templateId)}/update`;
        overwriteDialog.close();
        form.requestSubmit(overwriteButton);
      });
      overwriteList.append(option);
    });
    overwriteDialog.showModal();
  });

  newNoticeButton?.addEventListener("click", () => {
    form.reset();
    form.dataset.loadedTemplateId = "";
    if (loadedTemplateId) loadedTemplateId.value = "";
    if (templateStatus) templateStatus.textContent = "새 공지 작성 중입니다. 템플릿은 별도로 저장됩니다.";
    if (overwriteButton) overwriteButton.formAction = "";
    destinationSelect?.dispatchEvent(new Event("change", { bubbles: true }));
    modeSelect?.dispatchEvent(new Event("change", { bubbles: true }));
    updatePreview();
    showToast("새 공지 작성 상태로 되돌렸습니다.");
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function setupNoticeDmEmbedPanel(root = document) {
  const form = root.querySelector("[data-notice-dm-form]");
  if (!form || form.dataset.noticeDmReady === "true") return;
  form.dataset.noticeDmReady = "true";

  const componentInput = form.querySelector('[name="noticeDmComponentsBody"]');
  const roleSelect = form.querySelector("[data-notice-dm-component-role]");
  const modeSelect = form.querySelector("[data-notice-dm-mode]");
  const messageField = form.querySelector("[data-notice-dm-message-field]");
  const embedFields = form.querySelector("[data-notice-dm-embed-fields]");
  const updateMode = () => {
    const isMessage = modeSelect?.value === "message";
    const setVisible = (element, visible) => {
      if (!element) return;
      element.hidden = !visible;
      element.style.display = visible ? "" : "none";
      element.setAttribute("aria-hidden", String(!visible));
    };
    setVisible(messageField, isMessage);
    setVisible(embedFields, !isMessage);
  };
  const insertMentionToken = (targetName = "noticeDmComponentsBody") => {
    const target = form.querySelector(`[name="${targetName}"]`) || componentInput;
    if (!target) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    target.value = `${target.value.slice(0, start)}{user}${target.value.slice(end)}`;
    target.focus();
    target.setSelectionRange(start + 6, start + 6);
    target.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const insertComponentSyntax = (syntax) => {
    if (!componentInput) return;
    const current = componentInput.value.trimEnd();
    componentInput.value = `${current ? `${current}\n` : ""}${syntax}`;
    componentInput.focus();
    componentInput.setSelectionRange(componentInput.value.length, componentInput.value.length);
    componentInput.dispatchEvent(new Event("input", { bubbles: true }));
  };

  form.querySelectorAll("[data-notice-dm-component-insert]").forEach((button) => {
    button.addEventListener("click", () => insertComponentSyntax(button.dataset.noticeDmComponentInsert || ""));
  });
  form.querySelectorAll("[data-notice-dm-mention-insert]").forEach((button) => {
    button.addEventListener("click", () => insertMentionToken(button.dataset.noticeDmMentionTarget || "noticeDmComponentsBody"));
  });
  roleSelect?.addEventListener("change", () => {
    if (roleSelect.value) insertComponentSyntax(`@${roleSelect.value}`);
    roleSelect.value = "";
  });
  modeSelect?.addEventListener("change", updateMode);
  updateMode();
}

function setupChannelComboboxes(root = document) {
  const selectors = 'select';
  const selects = [...root.querySelectorAll(selectors)].filter((select) => !select.dataset.comboReady);
  const closeAll = (except) => {
    document.querySelectorAll(".channel-combobox.is-open").forEach((combo) => {
      if (combo !== except) combo.classList.remove("is-open");
    });
  };
  selects.forEach((select) => {
    select.dataset.comboReady = "true";
    const combo = document.createElement("div");
    combo.className = "channel-combobox";
    combo.dataset.channelCombobox = "true";
    const input = document.createElement("input");
    input.type = "search";
    input.className = "channel-combobox-input";
    input.autocomplete = "off";
    input.setAttribute("aria-label", select.previousElementSibling?.textContent?.trim() || "채널 선택");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("role", "combobox");
    const list = document.createElement("div");
    list.className = "channel-combobox-list";
    list.setAttribute("role", "listbox");
    const allowEmpty = select.dataset.comboNoEmpty !== "true";
    const emptyPlaceholder = select.dataset.comboPlaceholder || "채널 이름 검색 또는 선택";
    combo.append(input, list);
    select.parentNode.insertBefore(combo, select);
    select.style.display = "none";
    const getOptions = () => [...select.options].filter((option) => option.value);
    const updateLabel = () => {
      const selected = select.options[select.selectedIndex];
      input.value = selected?.value ? selected.textContent.trim() : "";
      input.placeholder = selected?.value ? (select.dataset.comboPlaceholder || "채널 변경") : emptyPlaceholder;
    };
    const render = (query = "") => {
      const normalized = query.trim().toLowerCase();
      list.replaceChildren();
      if (allowEmpty) {
        const empty = document.createElement("button");
        empty.type = "button";
        empty.className = "channel-combobox-option is-empty";
        empty.textContent = "선택 안 함";
        empty.addEventListener("click", () => {
          select.value = "";
          select.dispatchEvent(new Event("change", { bubbles: true }));
          updateLabel();
          combo.classList.remove("is-open");
          input.setAttribute("aria-expanded", "false");
        });
        list.append(empty);
      }
      const matches = getOptions().filter((option) => option.textContent.toLowerCase().includes(normalized));
      matches.forEach((option) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "channel-combobox-option";
        item.textContent = option.textContent.trim();
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(option.value === select.value));
        item.addEventListener("click", () => {
          select.value = option.value;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          updateLabel();
          combo.classList.remove("is-open");
          input.setAttribute("aria-expanded", "false");
        });
        list.append(item);
      });
      if (!matches.length) {
        const noMatch = document.createElement("span");
        noMatch.className = "channel-combobox-empty";
        noMatch.textContent = "검색 결과가 없습니다.";
        list.append(noMatch);
      }
    };
    input.addEventListener("focus", () => {
      closeAll(combo);
      combo.classList.add("is-open");
      input.setAttribute("aria-expanded", "true");
      render(input.value === select.options[select.selectedIndex]?.textContent?.trim() ? "" : input.value);
    });
    input.addEventListener("input", () => {
      closeAll(combo);
      combo.classList.add("is-open");
      input.setAttribute("aria-expanded", "true");
      render(input.value);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        updateLabel();
        combo.classList.remove("is-open");
        input.setAttribute("aria-expanded", "false");
      }
    });
    updateLabel();
    render();
  });
  if (!document.body.dataset.channelComboboxDocumentReady) {
    document.addEventListener("click", (event) => {
      if (event.target.closest(".channel-combobox")) return;
      closeAll(null);
      document.querySelectorAll(".channel-combobox-input").forEach((input) => input.setAttribute("aria-expanded", "false"));
    }, { passive: true });
    document.body.dataset.channelComboboxDocumentReady = "true";
  }
}
window.setupChannelComboboxes = setupChannelComboboxes;
function setupShopPanel(root = document) {
  const list = root.querySelector("[data-shop-product-list]");
  const add = root.querySelector("[data-shop-add-product]");
  const settingsForm = root.querySelector("#shop-settings-form");
  const channelSelect = settingsForm?.querySelector('[name="shopMessageChannelId"]');
  const publishButton = settingsForm?.querySelector('button[formaction*="/shop/publish"]');
  const shopBodyInput = settingsForm?.querySelector('[name="shopEmbedBody"]');
  const imageInsertButton = settingsForm?.querySelector("[data-shop-image-insert]");
  imageInsertButton?.addEventListener("click", () => {
    if (!shopBodyInput) return;
    const start = shopBodyInput.selectionStart ?? shopBodyInput.value.length;
    const end = shopBodyInput.selectionEnd ?? start;
    const syntax = "[Image] (이미지링크)";
    shopBodyInput.value = `${shopBodyInput.value.slice(0, start)}${syntax}${shopBodyInput.value.slice(end)}`;
    shopBodyInput.focus();
    shopBodyInput.setSelectionRange(start + syntax.length, start + syntax.length);
    shopBodyInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  publishButton?.addEventListener("click", (event) => {
    if (!channelSelect?.value) {
      event.preventDefault();
      showToast("상점 임베드를 게시할 채널을 선택하세요.");
    }
  });
  if (!list || !add) return;
  const bindProductAccordion = (row) => {
    const toggle = row.querySelector("[data-shop-product-toggle]");
    const title = row.querySelector("[data-shop-product-title]");
    const nameInput = row.querySelector('[name="productName"]');
    if (title && nameInput && nameInput.dataset.titleReady !== "true") {
      nameInput.dataset.titleReady = "true";
      const updateTitle = () => { title.textContent = nameInput.value.trim() || "새 상품"; };
      nameInput.addEventListener("input", updateTitle);
      updateTitle();
    }
    if (!toggle || toggle.dataset.ready === "true") return;
    toggle.dataset.ready = "true";
    const update = () => {
      const collapsed = row.classList.contains("is-collapsed");
      toggle.setAttribute("aria-expanded", String(!collapsed));
      toggle.setAttribute("aria-label", collapsed ? "상품 펼치기" : "상품 접기");
      toggle.classList.toggle("is-collapsed", collapsed);
    };
    toggle.addEventListener("click", () => {
      row.classList.toggle("is-collapsed");
      update();
    });
    update();
  };
  const bindFixedStock = (row) => {
    const toggle = row.querySelector("[data-shop-fixed-stock]");
    const stockField = row.querySelector("[data-shop-stock-field]");
    const field = row.querySelector(".shop-fixed-stock-field");
    if (!toggle || !field || !stockField || toggle.dataset.ready === "true") return;
    toggle.dataset.ready = "true";
    const update = () => {
      row.classList.toggle("is-fixed-stock", toggle.checked);
      field.hidden = !toggle.checked;
      stockField.hidden = toggle.checked;
    };
    toggle.addEventListener("change", update);
    update();
  };
  const bindRemove = (row) => {
    row.querySelector("[data-shop-remove-product]")?.addEventListener("click", () => row.remove());
    bindProductAccordion(row);
    bindFixedStock(row);
  };
  list.querySelectorAll("[data-shop-product]").forEach(bindRemove);
  add.addEventListener("click", () => {
    const row = document.createElement("div");
    row.className = "shop-product-row";
    row.dataset.shopProduct = "";
    row.innerHTML = `<input type="hidden" name="productId" value="" /><div class="shop-product-head"><strong data-shop-product-title>새 상품</strong><div class="shop-product-head-actions"><button class="shop-product-collapse" type="button" data-shop-product-toggle aria-expanded="true" aria-label="상품 접기"><span class="shop-product-chevron" aria-hidden="true"></span></button><button class="ghost danger shop-action-button" type="button" data-shop-remove-product>삭제</button></div></div><label class="field"><span>상품명</span><input name="productName" required /></label><label class="field"><span>가격</span><input type="number" min="0" name="productPrice" value="0" required /></label><label class="field full"><span>상품 설명</span><input name="productDescription" /></label><label class="field full shop-stock-field" data-shop-stock-field><span>재고 내용(한 줄당 1개)</span><textarea name="productDelivery" rows="5" placeholder="재고 1\n재고 2\n재고 3"></textarea><small class="muted">구매 시 위에서부터 하나씩 DM으로 전달됩니다.</small></label><label class="field toggle full shop-fixed-stock-toggle"><input type="hidden" name="productFixedStock" value="off" /><input type="checkbox" name="productFixedStock" value="on" data-shop-fixed-stock /><span>고정 재고 사용</span></label><label class="field full shop-fixed-stock-field" hidden><span>고정 재고 내용</span><textarea name="productFixedStockContent" rows="4" placeholder="구매할 때마다 반복 지급할 내용을 입력하세요."></textarea><small class="muted">구매할 때마다 반복해서 DM으로 지급됩니다.</small></label><label class="field toggle"><input type="checkbox" name="productEnabled" value="" checked /><span>판매 중</span></label>`;
    list.append(row); bindRemove(row);
  });
}

function setupTabs() {
  sidebarTabs.forEach((button) => button.addEventListener("click", (event) => {
    navigateToTab(button.dataset.tab, event);
  }));
  window.addEventListener("popstate", () => {
    const section = new URL(window.location.href).searchParams.get("section");
    navigateToTab(section || defaultTab);
  });
}

function setupPollLiveRefresh() {
  if (window.__pollLiveRefreshTimer) {
    window.clearInterval(window.__pollLiveRefreshTimer);
    window.__pollLiveRefreshTimer = null;
  }
  const pollPanel = document.querySelector('[data-live-panel="polls"]');
  if (!pollPanel) return;
  let refreshing = false;
  const refresh = async () => {
    if (refreshing || document.hidden) return;
    refreshing = true;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("section", "polls");
      url.searchParams.set("partial", "polls");
      const response = await fetch(url, { headers: { Accept: "text/html" } });
      if (!response.ok) return;
      const html = await response.text();
      const parsed = new DOMParser().parseFromString(html, "text/html");
      const nextPanel = parsed.querySelector('[data-live-panel="polls"]');
      const currentPanel = document.querySelector('[data-live-panel="polls"]');
      if (nextPanel && currentPanel && nextPanel.innerHTML !== currentPanel.innerHTML) {
        currentPanel.replaceWith(nextPanel);
      }
    } catch {
      // A temporary network error should not interrupt the dashboard.
    } finally {
      refreshing = false;
    }
  };
  window.__pollLiveRefreshTimer = window.setInterval(refresh, 5000);
}

function setupOverviewLiveRefresh() {
  if (window.__overviewLiveRefreshTimer) {
    window.clearInterval(window.__overviewLiveRefreshTimer);
    window.__overviewLiveRefreshTimer = null;
  }
  const count = document.querySelector("[data-overview-active-poll-count]");
  const summary = document.querySelector("[data-overview-active-poll-summary]");
  if (!count && !summary) return;
  const refresh = async () => {
    if (document.hidden) return;
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("section", "overview");
      url.searchParams.set("partial", "overview-status");
      const response = await fetch(url, { headers: { Accept: "application/json" } });
      const payload = await response.json();
      if (!response.ok || !payload?.ok) return;
      const activePollCount = Number(payload.activePollCount) || 0;
      if (count) count.textContent = String(activePollCount);
      if (summary) summary.textContent = `${activePollCount}개`;
    } catch {
      // A temporary network error should not interrupt the dashboard.
    }
  };
  window.__overviewLiveRefreshTimer = window.setInterval(refresh, 5000);
}

function setupSearch() {
  if (!searchInput) {
    return;
  }

  searchInput.addEventListener("input", (event) => {
    renderSearchResults(event.target.value);
  });

  searchInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") {
      return;
    }

    const matches = collectTabMatches(searchInput.value);
    if (!matches.length) {
      return;
    }

    event.preventDefault();
    navigateToTab(matches[0].dataset.tab);
  });
}

window.initializeDashboardPanel = (root) => {
  setupDurationInputs(root);
  setupEventsPanel(root);
  setupWelcomeComponentTools(root);
  setupPurchaseFeedbackVariableButtons(root);
  setupChannelComboboxes(root);
  setupShopPanel(root);
  setupEmbedPanel(root);
  setupNoticeDmEmbedPanel(root);
};
window.initializeDashboardPanel(document);
setupTabs();
setupPollLiveRefresh();
setupOverviewLiveRefresh();
setupSearch();
injectFeatureToggles();
setupForms();
