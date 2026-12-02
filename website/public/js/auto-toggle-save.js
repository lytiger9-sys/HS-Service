(() => {
  const isAutoSavedToggle = (input) => {
    if (input.dataset.autoSaveToggle === "false") return false;
    if (input.name?.startsWith("staffAuto")) return false;
    return input.closest(".field.toggle") !== null || /Enabled$/.test(input.name || "");
  };

  document.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    if (!isAutoSavedToggle(input) || input.dataset.autoSaveToggle === "true") return;
    input.dataset.autoSaveToggle = "true";
    input.addEventListener("change", () => {
      const form = input.form || (input.form?.id ? document.getElementById(input.form.id) : null) || (input.getAttribute("form") ? document.getElementById(input.getAttribute("form")) : null);
      if (!form || form.dataset.autoToggleSubmitting === "true") return;
      form.dataset.autoToggleSubmitting = "true";
      form.requestSubmit();
      window.setTimeout(() => { form.dataset.autoToggleSubmitting = "false"; }, 1500);
    });
  });
})();
