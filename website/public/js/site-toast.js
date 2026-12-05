(() => {
  const toast = document.createElement("div");
  toast.className = "save-toast site-toast";
  toast.hidden = true;
  toast.setAttribute("aria-live", "polite");
    document.addEventListener("DOMContentLoaded", () => {
      if (!toast.isConnected) document.body.appendChild(toast);
      const initialMessage = document.body.dataset.siteToastMessage;
      if (initialMessage) showSiteToast(initialMessage, document.body.dataset.siteToastType || "error");
    });

  function showSiteToast(message, type = "error") {
    if (!message) return;
    toast.textContent = String(message);
    toast.dataset.type = type;
    toast.hidden = false;
    toast.classList.add("is-visible");
    window.clearTimeout(showSiteToast.timer);
    showSiteToast.timer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
      toast.hidden = true;
    }, type === "error" ? 6000 : 5000);
  }

  window.showSiteToast = showSiteToast;

  function shouldHandle(form) {
    const method = String(form.method || "get").toLowerCase();
    const action = String(form.action || "");
    if (method !== "post") return false;
    if (form.dataset.toastForm === "true") return true;
    if (!/^https?:\/\//i.test(action) && !action.startsWith("/")) return false;
    if (!action.includes("/guild/") && !action.includes("/license/") && !(action.includes("/api/") && action.includes("/settings/"))) return false;
    return !/\/license\/(login|logout|switch)(?:[/?#]|$)/.test(action);
  }

  async function refreshPartial(url, targets = []) {
    const response = await fetch(url, { credentials: "same-origin", headers: { Accept: "text/html", "X-Requested-With": "fetch" } });
    if (!response.ok) throw new Error("최신 목록을 불러오지 못했습니다.");
    const html = await response.text();
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const names = Array.isArray(targets) && targets.length ? targets : ["partner"];
    names.forEach((name) => {
      const selector = `[data-panel="${name}"], [data-partial-target="${name}"]`;
      const incoming = parsed.querySelector(selector);
      const current = document.querySelector(selector);
      if (!incoming || !current) throw new Error("목록 화면을 갱신하지 못했습니다.");
            incoming.className = current.className;
      current.replaceWith(incoming);
      window.initializeDashboardPanel?.(incoming);

    });
  }
  window.refreshDashboardPartial = refreshPartial;

  async function submitWithToast(event) {
    const form = event.target;
    if (!shouldHandle(form) || form.dataset.toastSubmitting === "true") return;

    if (form.dataset.confirmReset === "true") {
      const confirmed = window.confirm(form.dataset.confirmMessage || "서버 데이터를 기본값으로 초기화할까요?");
      if (!confirmed) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
    }

    event.preventDefault();
    window.normalizeDurationInputs?.(form);
    form.dataset.toastSubmitting = "true";
    const submitter = event.submitter;
    const buttons = [...form.querySelectorAll("button, input[type=submit]")];
    const statusButton = submitter || buttons.find((button) => button.type === "submit");
    const originalButtonMarkup = statusButton?.innerHTML || "";
    const originalButtonValue = statusButton?.value || "";
    const setButtonState = (state, label) => {
      if (!statusButton) return;
      statusButton.dataset.saveState = state;
      statusButton.innerHTML = `<span class="button-status-spinner" aria-hidden="true"></span>${label}`;
      if ("value" in statusButton) statusButton.value = label;
    };
    buttons.forEach((button) => { button.disabled = true; });
    const savingLabel = statusButton?.dataset.toastSavingLabel || "저장 중...";
    const successLabel = statusButton?.dataset.toastSuccessLabel || "저장됨";
    setButtonState("saving", savingLabel);
    showSiteToast(statusButton?.dataset.toastSavingMessage || "저장 중입니다...", "info");
    try {
      const data = new FormData(form);
      const checkboxInputs = new Set([
        ...Array.from(form.querySelectorAll('input[type="checkbox"][name]')),
        ...(form.id ? Array.from(document.querySelectorAll(`input[type="checkbox"][form="${form.id}"][name]`)) : [])
      ]);
      checkboxInputs.forEach((input) => {
        data.set(input.name, input.checked ? "on" : "off");
      });
      if (submitter?.name && !data.has(submitter.name)) data.append(submitter.name, submitter.value || "");
      const action = submitter?.hasAttribute?.("formaction") ? submitter.formAction : form.action;
      const method = submitter?.hasAttribute?.("formmethod") ? submitter.formMethod.toUpperCase() : (form.method || "POST").toUpperCase();
      const encoded = new URLSearchParams();
      for (const [key, value] of data.entries()) {
        encoded.append(key, String(value));
      }
      const response = await fetch(action, {
        method,
        credentials: "same-origin",
        headers: {
          "X-Requested-With": "fetch",
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"
        },
        body: encoded
      });
      const contentType = response.headers.get("content-type") || "";
      let payload = null;
      let responseText = "";
      if (contentType.includes("application/json")) {
        payload = await response.json().catch(() => null);
      } else {
        responseText = await response.text().catch(() => "");
      }
      if (!response.ok || !payload?.ok) {
        const fallback = payload?.message
          || responseText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()
          || (response.status === 401 ? "관리자 세션이 만료되었습니다. 다시 로그인해 주세요." : "저장 요청이 거부되었습니다. 페이지를 새로고침한 뒤 다시 시도해 주세요.");
        throw new Error(`${fallback} (${response.status})`);
      }
      if (form.dataset.toastForm === "true" && payload.featureBans) {
        Object.entries(payload.featureBans).forEach(([featureId, banned]) => {
          const input = form.querySelector(`input[type="checkbox"][name="feature_${featureId}"]`);
          if (input) input.checked = ![true, 1, "true", "1", "on", "yes", "enabled"].includes(banned);
        });
        const otherCommands = form.querySelector('input[type="checkbox"][name="otherCommandsEnabled"]');
        if (otherCommands && payload.otherCommandsEnabled !== undefined) otherCommands.checked = [true, 1, "true", "1", "on", "yes", "enabled"].includes(payload.otherCommandsEnabled);
      }
      if (payload.partialUrl) {
        try {
          await refreshPartial(payload.partialUrl, payload.partialTargets);
        } catch (refreshError) {
          throw refreshError;
        }
      }
      const requestPath = new URL(action, window.location.origin).pathname;
      if (requestPath === "/license/issue" || /^\/license\/[^/]+\/revoke$/.test(requestPath)) {
        window.dispatchEvent(new CustomEvent("license:changed", { detail: payload }));
      }
      setButtonState("saved", successLabel);
      showSiteToast(payload.message || "저장되었습니다.", "success");
      window.setTimeout(() => {
        if (statusButton?.dataset.saveState === "saved") {
          statusButton.innerHTML = originalButtonMarkup;
          if ("value" in statusButton) statusButton.value = originalButtonValue;
          delete statusButton.dataset.saveState;
        }
      }, 1600);
      if (payload.redirect) {
        window.setTimeout(() => { window.location.assign(payload.redirect); }, 350);
      }

    } catch (error) {
      setButtonState("error", "저장 실패");
      showSiteToast(error?.message || "요청을 처리하지 못했습니다.", "error");
      window.setTimeout(() => {
        if (statusButton?.dataset.saveState === "error") {
          statusButton.innerHTML = originalButtonMarkup;
          if ("value" in statusButton) statusButton.value = originalButtonValue;
          delete statusButton.dataset.saveState;
        }
      }, 1800);
    } finally {
      form.dataset.toastSubmitting = "false";
      buttons.forEach((button) => { button.disabled = false; });
    }
  }

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (form && String(form.tagName).toLowerCase() === "form") submitWithToast(event);
  }, true);

  document.addEventListener("click", async (event) => {
    const copyButton = event.target.closest?.("[data-banner-copy]");
    if (copyButton) {
      const value = copyButton.dataset.bannerCopy || "";
      try {
        await navigator.clipboard.writeText(value);
        showSiteToast("상단배너 라이선스 키를 복사했습니다.", "success");
      } catch {
        showSiteToast("키 복사에 실패했습니다. 브라우저 권한을 확인해 주세요.", "error");
      }
      return;
    }
    const deleteButton = event.target.closest?.("[data-banner-delete]");
    if (!deleteButton) return;
    if (!window.confirm("이 상단배너 라이선스를 삭제할까요?")) return;
    deleteButton.disabled = true;
    try {
      const response = await fetch(deleteButton.dataset.bannerDeleteUrl, { method: "POST", credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "fetch" } });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) throw new Error(payload?.message || "라이선스 삭제에 실패했습니다.");
      if (payload.partialUrl) await refreshPartial(payload.partialUrl, payload.partialTargets);
      showSiteToast(payload.message || "상단배너 라이선스를 삭제했습니다.", "success");
    } catch (error) {
      deleteButton.disabled = false;
      showSiteToast(error?.message || "라이선스 삭제에 실패했습니다.", "error");
    }
  });
})();
