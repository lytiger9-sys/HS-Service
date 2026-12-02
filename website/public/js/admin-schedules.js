(() => {
  const form = document.querySelector("[data-admin-schedules-form]");
  if (!form) return;

  let saveTimer = null;
  let saving = false;
  let saveAgain = false;

  const updateSummary = (card) => {
    const clockIn = card.querySelector('input[name^="staffAutoClockIn_"]')?.value || "--:--";
    const clockOut = card.querySelector('input[name^="staffAutoClockOut_"]')?.value || "--:--";
    const summary = card.querySelector(".admin-schedule-summary");
    if (summary) {
      summary.textContent = clockIn === "--:--" && clockOut === "--:--"
        ? "출퇴근 시간이 설정되지 않았습니다."
        : `출근 ${clockIn} · 퇴근 ${clockOut}`;
    }
  };

  const serializeForm = () => {
    const data = new URLSearchParams();
    form.querySelectorAll("input, select, textarea").forEach((input) => {
      if (!input.name || input.disabled || input.type === "submit" || input.type === "button") return;
      if (input.type === "checkbox") {
        data.set(input.name, input.checked ? "on" : "off");
        return;
      }
      data.append(input.name, input.value || "");
    });
    return data;
  };

  const save = async () => {
    if (saving) {
      saveAgain = true;
      return;
    }

    saving = true;
    try {
      const response = await fetch(form.action, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "X-Requested-With": "fetch",
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"
        },
        body: serializeForm()
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.ok) {
        throw new Error(payload?.message || "자동 출퇴근 설정 저장에 실패했습니다.");
      }
    } catch (error) {
      window.showSiteToast?.(error.message || "자동 출퇴근 설정 저장에 실패했습니다.", "error");
    } finally {
      saving = false;
      if (saveAgain) {
        saveAgain = false;
        save();
      }
    }
  };

  const scheduleInputs = form.querySelectorAll('input[type="time"], input[type="checkbox"]');
  scheduleInputs.forEach((input) => {
    const change = () => {
      updateSummary(input.closest(".admin-card"));
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(save, 450);
    };
    input.addEventListener("input", change);
    input.addEventListener("change", change);
  });
})();
