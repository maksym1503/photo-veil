(() => {
  const languages = [
    { code: "en", native: "English" },
    { code: "uk", native: "Українська" },
    { code: "pl", native: "Polski" },
    { code: "de", native: "Deutsch" },
    { code: "es", native: "Español" },
  ];

  const copy = {
    en: {
      prototype: "Prototype",
      currentCard: "Current language",
      eyebrow: "YOUR VEIL",
      title: "Language",
      intro: "Choose the language you’d like to use in Veil.",
      current: "CURRENT LANGUAGE",
      choose: "Choose language",
      footnote: "Your choice applies to Veil on this screen.",
      panelEyebrow: "LANGUAGE",
      panelTitle: "Choose language",
      close: "Close language list",
      options: "Available languages",
      selected: "Selected",
      changed: "Language set to English.",
    },
    uk: {
      prototype: "Прототип",
      currentCard: "Поточна мова",
      eyebrow: "ВАШ VEIL",
      title: "Мова",
      intro: "Оберіть мову, якою хочете користуватися у Veil.",
      current: "ПОТОЧНА МОВА",
      choose: "Обрати мову",
      footnote: "Ваш вибір застосовано у Veil на цьому екрані.",
      panelEyebrow: "МОВА",
      panelTitle: "Оберіть мову",
      close: "Закрити список мов",
      options: "Доступні мови",
      selected: "Обрано",
      changed: "Мову змінено на українську.",
    },
    pl: {
      prototype: "Prototyp",
      currentCard: "Bieżący język",
      eyebrow: "TWÓJ VEIL",
      title: "Język",
      intro: "Wybierz język, którego chcesz używać w Veil.",
      current: "BIEŻĄCY JĘZYK",
      choose: "Wybierz język",
      footnote: "Twój wybór obowiązuje w Veil na tym ekranie.",
      panelEyebrow: "JĘZYK",
      panelTitle: "Wybierz język",
      close: "Zamknij listę języków",
      options: "Dostępne języki",
      selected: "Wybrano",
      changed: "Ustawiono język polski.",
    },
    de: {
      prototype: "Prototyp",
      currentCard: "Aktuelle Sprache",
      eyebrow: "DEIN VEIL",
      title: "Sprache",
      intro: "Wähle die Sprache, die du in Veil verwenden möchtest.",
      current: "AKTUELLE SPRACHE",
      choose: "Sprache auswählen",
      footnote: "Deine Auswahl gilt in Veil auf diesem Bildschirm.",
      panelEyebrow: "SPRACHE",
      panelTitle: "Sprache auswählen",
      close: "Sprachauswahl schließen",
      options: "Verfügbare Sprachen",
      selected: "Ausgewählt",
      changed: "Sprache auf Deutsch eingestellt.",
    },
    es: {
      prototype: "Prototipo",
      currentCard: "Idioma actual",
      eyebrow: "TU VEIL",
      title: "Idioma",
      intro: "Elige el idioma que quieres usar en Veil.",
      current: "IDIOMA ACTUAL",
      choose: "Elegir idioma",
      footnote: "Tu elección se aplica a Veil en esta pantalla.",
      panelEyebrow: "IDIOMA",
      panelTitle: "Elegir idioma",
      close: "Cerrar lista de idiomas",
      options: "Idiomas disponibles",
      selected: "Seleccionado",
      changed: "Idioma cambiado a español.",
    },
  };

  const byId = (id) => document.getElementById(id);
  const ui = {
    prototype: byId("prototype-tag"),
    currentCard: byId("current-card"),
    eyebrow: byId("eyebrow"),
    title: byId("screen-title"),
    intro: byId("intro"),
    currentLabel: byId("current-label"),
    current: byId("current-language"),
    choose: byId("choose-label"),
    footnote: byId("footnote"),
    panelEyebrow: byId("panel-eyebrow"),
    panelTitle: byId("panel-title"),
    panel: byId("language-panel"),
    options: byId("language-options"),
    open: byId("choose-button"),
    close: byId("close-button"),
    status: byId("status"),
  };
  let active = "en";

  function render() {
    const text = copy[active];
    document.documentElement.lang = active;
    document.title = `Veil · ${text.title}`;
    ui.prototype.textContent = text.prototype;
    ui.currentCard.setAttribute("aria-label", text.currentCard);
    ui.eyebrow.textContent = text.eyebrow;
    ui.title.textContent = text.title;
    ui.intro.textContent = text.intro;
    ui.currentLabel.textContent = text.current;
    ui.current.textContent = languages.find(
      (language) => language.code === active,
    ).native;
    ui.choose.textContent = text.choose;
    ui.footnote.textContent = text.footnote;
    ui.panelEyebrow.textContent = text.panelEyebrow;
    ui.panelTitle.textContent = text.panelTitle;
    ui.close.setAttribute("aria-label", text.close);
    ui.options.setAttribute("aria-label", text.options);
    ui.options.replaceChildren(
      ...languages.map((language) => {
        const button = document.createElement("button");
        const selected = language.code === active;
        button.type = "button";
        button.className = `language-option${selected ? " is-active" : ""}`;
        button.setAttribute("lang", language.code);
        button.setAttribute("aria-pressed", String(selected));
        button.innerHTML = `<span class="option-name"></span><span class="option-state" aria-hidden="true"></span>`;
        button.querySelector(".option-name").textContent = language.native;
        button.querySelector(".option-state").textContent = selected
          ? `✓ ${text.selected}`
          : "";
        button.addEventListener("click", () => select(language.code));
        return button;
      }),
    );
  }

  function openPanel() {
    ui.panel.hidden = false;
    ui.options.querySelector('button[aria-pressed="true"]')?.focus();
  }

  function closePanel() {
    if (ui.panel.hidden) return;
    ui.panel.hidden = true;
    ui.open.focus();
  }

  function select(code) {
    active = code;
    ui.status.textContent = copy[active].changed;
    render();
    closePanel();
  }

  ui.open.addEventListener("click", openPanel);
  ui.close.addEventListener("click", closePanel);
  ui.panel.addEventListener("click", (event) => {
    if (
      event.target instanceof HTMLElement &&
      event.target.dataset.dismiss === "true"
    )
      closePanel();
  });
  document.addEventListener("keydown", (event) => {
    if (ui.panel.hidden) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closePanel();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...ui.panel.querySelectorAll("button:not(:disabled)")];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  render();
})();
