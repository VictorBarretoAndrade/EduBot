import assert from "node:assert/strict";
import { test } from "node:test";
import { idDoYoutube, legendaLigada } from "../src/services/youtube.ts";

test("todos os formatos de link", () => {
  for (const u of [
    "https://www.youtube.com/watch?v=WUvTyaaNkzM", "https://youtube.com/watch?list=PL1&v=WUvTyaaNkzM&t=3s",
    "https://youtu.be/WUvTyaaNkzM?si=x", "https://m.youtube.com/watch?app=desktop&v=WUvTyaaNkzM",
    "https://www.youtube.com/shorts/WUvTyaaNkzM", "https://www.youtube.com/live/WUvTyaaNkzM?feature=share",
    "https://www.youtube-nocookie.com/embed/WUvTyaaNkzM", " https://www.youtube.com/v/WUvTyaaNkzM "
  ]) assert.equal(idDoYoutube(u), "WUvTyaaNkzM", u);
});
test("o que não é vídeo do YouTube", () => {
  for (const u of [null, "", "x", "https://www.youtube.com/@canal", "https://vimeo.com/123", "https://evilyoutube.com/watch?v=WUvTyaaNkzM", "https://youtu.be/curto"])
    assert.equal(idDoYoutube(u), null, String(u));
});
test("legenda pedida no link", () => {
  assert.equal(legendaLigada("https://www.youtube.com/watch?v=WUvTyaaNkzM&cc_load_policy=1"), true);
  assert.equal(legendaLigada("https://www.youtube.com/watch?v=WUvTyaaNkzM"), false);
});
