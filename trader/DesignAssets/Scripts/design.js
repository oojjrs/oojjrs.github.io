(() => {
  const main = document.querySelector("main");
  const links = [...document.querySelectorAll("nav a")];
  const pages = new Map();
  const sections = new Map();

  window.TraderDesign = {
    page(id, names) { pages.set(id, names); },
    section(key, html) { sections.set(key, html); }
  };

  function load(directory, key) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `DesignAssets/${directory}/${key}.js`;
      script.onload = resolve;
      script.onerror = () => reject(new Error(script.src));
      document.head.append(script);
    });
  }

  async function buildPage(link) {
    const id = link.hash.slice(1);
    const page = document.createElement("article");
    page.id = id;
    page.hidden = true;
    const heading = document.createElement("h2");
    heading.textContent = link.textContent;
    page.append(heading);
    main.append(page);

    await load("Pages", id);
    const blocks = await Promise.all(pages.get(id).map(async name => {
      const key = id + "/" + name;
      await load("Sections", key);
      const section = document.createElement("section");
      section.id = key;
      section.innerHTML = sections.get(key);
      return section;
    }));
    page.append(...blocks);
  }

  function showPage() {
    let hash = location.hash.slice(1);
    try { hash = decodeURIComponent(hash); } catch { hash = ""; }
    const target = document.getElementById(hash);
    const page = target?.closest("article") || main.firstElementChild;
    for (const article of main.children) article.hidden = article !== page;
    for (const link of links) {
      if (link.hash === "#" + page.id) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    main.scrollTop = 0;
    if (target && target !== page && page.contains(target)) {
      for (let node = target; node !== page; node = node.parentElement) {
        if (node.tagName === "DETAILS") node.open = true;
      }
      target.scrollIntoView({ block: "start" });
    }
  }

  Promise.all(links.map(link => buildPage(link).catch(error => console.error(error)))).then(() => {
    window.addEventListener("hashchange", showPage);
    document.addEventListener("click", event => {
      const link = event.target.closest('a[href^="#"]');
      if (!link || link.hash !== location.hash || event.defaultPrevented ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      showPage();
    });
    showPage();
  });
})();
