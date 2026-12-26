try {
  var t = localStorage.getItem("learnia-tema");
  if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
} catch (e) {}
