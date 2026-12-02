/**
 * main.js — 시작점: 템플릿 목록을 불러오고, 주소(#)에 따라 화면을 바꿉니다.
 *   #/            DM 고르기
 *   #/dm/<폴더>    DM 만들기
 */
import { loadCatalog } from "./templates.js?v=20261202a";
import { store } from "./store.js?v=20261202a";
import { openProfileModal, toast } from "./ui.js?v=20261202a";
import { renderGallery, resetGallery } from "./pages/gallery.js?v=20261202a";
import { renderEditor } from "./pages/editor.js?v=20261202a";

const app = document.getElementById("app");
let catalog = null;

/* 목록 스크롤 위치: DM을 열 때 기억해 두었다가 '〈 목록'(모바일)으로 돌아오면 그 자리로 */
let galleryScrollY = 0;
let restoreGalleryScroll = false;
const goHome = (all = false, { keepScroll = false } = {}) => {
  if (all) resetGallery();
  restoreGalleryScroll = keepScroll;
  location.hash = "#/";
};
const openTemplate = id => {
  if (!location.hash.startsWith("#/dm/")) galleryScrollY = window.scrollY;   // 목록에서 열 때만
  location.hash = `#/dm/${encodeURIComponent(id)}`;
};

function route() {
  const match = location.hash.match(/^#\/dm\/(.+)$/);
  const template = match && catalog.templates.find(t => t.id === decodeURIComponent(match[1]));
  document.body.classList.toggle("is-editor", !!template);
  if (match && !template) { toast("찾는 DM이 없어서 목록으로 왔어요"); return goHome(); }
  if (template) renderEditor(app, template, catalog, { goHome, openTemplate });
  else renderGallery(app, catalog, openTemplate);
  window.scrollTo(0, !template && restoreGalleryScroll ? galleryScrollY : 0);
  restoreGalleryScroll = false;
  if (!store.profile) openProfileModal({ first: true, onSaved: () => route() });
}

async function start() {
  // 로고(고객 DM)를 누르면 어느 화면에서든 처음 화면으로
  const onHomeClick = () => {
    resetGallery();
    if (location.hash === "#/" || location.hash === "") route();
    else goHome();
  };
  for (const id of ["home-button", "home-title"]) document.getElementById(id).addEventListener("click", onHomeClick);
  try {
    catalog = await loadCatalog();
  } catch (error) {
    console.error(error);
    app.innerHTML = `<div class="empty"><strong>DM 목록을 불러오지 못했어요</strong><span>잠시 후 새로고침해 주세요.</span></div>`;
    return;
  }
  window.addEventListener("hashchange", route);
  route();
}

start();
