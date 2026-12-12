import { api } from "./api.js";
import { AREAS, EXCLUDE_OPTIONS } from "./config.js";

// ==================== STATE ====================
const PAGE_SIZE = 12;

const state = {
  places: [],
  filtered: [],
  visibleCount: PAGE_SIZE,
  isAppending: false,
  category: "all",
  area: "all",
  search: "",
  userCoords: null,
  selectedPlaceId: null,
  eatMealFilter: "all",
  eatShownIds: new Set(),
};

const SURVEY_KEY = "vivu_hd_food_survey_v1";
const VOTES_KEY = "vivu_hd_review_votes_v1";

function getMyVotes() {
  try {
    return JSON.parse(localStorage.getItem(VOTES_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveMyVotes(map) {
  localStorage.setItem(VOTES_KEY, JSON.stringify(map));
}

// ==================== MINIMAL SVG ICONS ====================
const ICONS = {
  food: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>`,
  drink: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17 8h1a4 4 0 1 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>`,
  ev: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>`,
  gas: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2 2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>`,
  entertainment: `<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><line x1="6" x2="10" y1="12" y2="12"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="15" x2="15.01" y1="13" y2="13"/><line x1="18" x2="18.01" y1="11" y2="11"/><rect width="20" height="12" x="2" y="6" rx="2"/></svg>`,
};

// ==================== HELPERS ====================
function normalizeVi(str = "") {
  return String(str)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function esc(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatPrice(min, max) {
  const fmt = (n) => (n ? `${Math.round(n / 1000)}k` : "");
  if (min && max && min !== max) return `${fmt(min)} – ${fmt(max)}`;
  if (min) return fmt(min);
  if (max) return fmt(max);
  return "Liên hệ";
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDist(km) {
  if (km == null) return "";
  if (km < 1) return `${Math.round(km * 1000)}m`;
  return `${km.toFixed(1)}km`;
}

function showToast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => el.classList.add("hidden"), 3000);
}

function getCatMeta(place) {
  if (place.category === "food") return { svg: ICONS.food, label: "Ăn gì" };
  if (place.category === "drink") return { svg: ICONS.drink, label: "Uống gì" };
  if (place.category === "entertainment") return { svg: ICONS.entertainment, label: "Giải trí" };
  const isEv = (place.sub_category || "").toLowerCase().includes("sạc") || (place.name || "").toLowerCase().includes("sạc");
  return { svg: isEv ? ICONS.ev : ICONS.gas, label: isEv ? "Trạm sạc EV" : "Cây xăng" };
}

function getSurvey() {
  try {
    const raw = localStorage.getItem(SURVEY_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSurvey(profile) {
  localStorage.setItem(SURVEY_KEY, JSON.stringify(profile));
}

// ==================== LOAD & FILTER ====================
let hasShuffledInitial = false;

async function loadPlaces() {
  try {
    const data = await api.getPlaces("all");
    const fetched = data.places || [];
    if (!hasShuffledInitial) {
      // Luôn xáo trộn ngẫu nhiên thứ tự mỗi khi người dùng mở app
      state.places = shuffleArray(fetched);
      hasShuffledInitial = true;
    } else {
      // Giữ nguyên thứ tự hiện tại trong phiên khi chỉ cập nhật review/report/EV
      const byId = new Map(fetched.map((p) => [p.id, p]));
      const updated = state.places.map((p) => byId.get(p.id)).filter(Boolean);
      const existingIds = new Set(updated.map((p) => p.id));
      fetched.forEach((p) => {
        if (!existingIds.has(p.id)) updated.unshift(p);
      });
      state.places = updated;
    }
    applyFilters();
  } catch (err) {
    showToast(err.message);
  }
}

function applyFilters() {
  const q = normalizeVi(state.search.trim());
  let list = state.places.filter((p) => {
    if (state.category !== "all" && p.category !== state.category) return false;
    if (state.area !== "all" && p.area !== state.area) return false;
    if (q) {
      const haystack = normalizeVi(
        [
          p.name,
          p.address,
          p.sub_category,
          p.area,
          p.description,
          ...(p.menu_items || []).map((m) => `${m.dish_name} ${(m.tags || []).join(" ")}`),
        ].join(" ")
      );
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  if (state.userCoords) {
    list = list
      .map((p) => ({
        ...p,
        _distKm: haversineKm(state.userCoords.lat, state.userCoords.lng, p.lat, p.lng),
      }))
      .sort((a, b) => a._distKm - b._distKm);
  }

  state.filtered = list;
  state.visibleCount = PAGE_SIZE;
  renderList(true);
}

function buildPlaceCardHtml(p) {
  const meta = getCatMeta(p);
  const distStr = p._distKm != null ? ` · ${formatDist(p._distKm)}` : "";
  const ratingStr = p.review_count ? ` · ★ ${p.avg_rating} (${p.review_count})` : "";
  const menuPreview = (p.menu_items || [])
    .slice(0, 3)
    .map((m) => `<span class="text-[11px] bg-neutral-100 text-neutral-700 px-2.5 py-0.5 rounded-full">${esc(m.dish_name)}</span>`)
    .join("");

  return `
    <article data-place-id="${esc(p.id)}" class="place-card px-4 py-4 hover:bg-neutral-50/80 cursor-pointer transition flex gap-3.5 items-start">
      <div class="w-10 h-10 rounded-full bg-neutral-100 text-black flex items-center justify-center shrink-0 border border-neutral-200/70">
        ${meta.svg}
      </div>

      <div class="min-w-0 flex-1 space-y-1.5">
        <div class="flex items-start justify-between gap-2">
          <h3 class="font-semibold text-[15px] text-black leading-snug">${esc(p.name)}</h3>
          <span class="text-[11px] text-neutral-400 shrink-0 mt-0.5">${esc(p.sub_category || meta.label)}</span>
        </div>

        <!-- Bấm thẳng vào địa chỉ để mở Google Maps -->
        <a
          href="${esc(p.google_maps_url)}"
          target="_blank"
          rel="noopener"
          class="gmaps-link inline-flex items-center gap-1 text-xs text-neutral-600 hover:text-black hover:underline underline-offset-2 transition max-w-full"
          title="Mở trên Google Maps"
        >
          <span class="truncate">${esc(p.address)}</span>
          <span class="shrink-0 text-neutral-400">↗</span>
        </a>

        <p class="text-[11px] text-neutral-400 font-medium">${esc(p.area)}${distStr}${ratingStr} · ${esc(p.opening_hours || "Đang cập nhật")}</p>

        ${p.status === "warning" ? `<p class="text-[11px] text-neutral-700 bg-neutral-100 inline-block px-2.5 py-0.5 rounded-full font-medium">Cộng đồng báo có thể đã đóng cửa</p>` : ""}

        ${menuPreview ? `<div class="pt-1 flex flex-wrap gap-1.5">${menuPreview}</div>` : ""}

        <div class="pt-1.5 flex items-center gap-4 text-xs text-neutral-500 font-medium">
          <a href="${esc(p.google_maps_url)}" target="_blank" rel="noopener" class="gmaps-link hover:text-black transition">Google Maps ↗</a>
          ${p.phone ? `<a href="tel:${esc(p.phone)}" class="gmaps-link hover:text-black transition">Gọi ${esc(p.phone)}</a>` : ""}
          <span class="hover:text-black transition">Xem chi tiết & Đánh giá</span>
        </div>
      </div>
    </article>`;
}

function bindCardEvents(rootEl) {
  rootEl.querySelectorAll(".gmaps-link").forEach((a) => {
    a.addEventListener("click", (e) => e.stopPropagation());
  });
  rootEl.querySelectorAll(".place-card").forEach((el) => {
    el.addEventListener("click", () => openPlaceDetail(el.dataset.placeId));
  });
}

function updateScrollSentinel() {
  const sentinel = document.getElementById("scrollSentinel");
  if (!sentinel) return;
  if (!state.filtered.length) {
    sentinel.innerHTML = "";
    return;
  }
  if (state.visibleCount < state.filtered.length) {
    sentinel.innerHTML = `
      <div class="inline-flex items-center gap-2 text-neutral-400">
        <span class="w-4 h-4 rounded-full border-2 border-neutral-300 border-t-black animate-spin"></span>
        <span>Đang tải thêm (${Math.min(state.visibleCount, state.filtered.length)}/${state.filtered.length})...</span>
      </div>`;
  } else {
    sentinel.innerHTML = `
      <div class="flex flex-col items-center gap-1.5 text-neutral-400">
        <span>Đã hiển thị hết ${state.filtered.length} địa điểm</span>
        ${state.filtered.length > PAGE_SIZE ? `<button type="button" id="btnBackToTop" class="text-black font-semibold hover:underline">Lên đầu trang ↑</button>` : ""}
      </div>`;
    document.getElementById("btnBackToTop")?.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }
}

function renderList(reset = true) {
  const container = document.getElementById("placesList");
  const countEl = document.getElementById("resultCount");
  countEl.textContent = `${state.filtered.length} địa điểm`;

  if (!state.filtered.length) {
    const rawQ = state.search.trim();
    const gmapsFallback = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
      (rawQ ? rawQ + ", " : "") + "Hải Dương"
    )}`;
    container.innerHTML = `
      <div class="text-center py-16 px-6 space-y-3">
        <p class="font-semibold text-sm text-black">Chưa có "${esc(rawQ || "địa điểm này")}" trong danh sách</p>
        <p class="text-xs text-neutral-500">Bạn có thể tìm nhanh trên Google Maps hoặc thêm ngay cho cộng đồng.</p>
        <div class="flex flex-wrap items-center justify-center gap-2 pt-1">
          <a href="${gmapsFallback}" target="_blank" rel="noopener" class="bg-black hover:bg-neutral-800 text-white text-xs font-semibold px-4 py-2 rounded-full transition">
            Tìm trên Google Maps ↗
          </a>
          <button id="btnEmptyContribute" class="bg-neutral-100 hover:bg-neutral-200 text-black text-xs font-semibold px-4 py-2 rounded-full transition">
            + Đóng góp địa điểm này
          </button>
        </div>
      </div>`;
    document.getElementById("btnEmptyContribute")?.addEventListener("click", () => {
      openContributeModal(rawQ);
    });
    updateScrollSentinel();
    return;
  }

  if (reset) {
    const firstBatch = state.filtered.slice(0, state.visibleCount);
    container.innerHTML = firstBatch.map(buildPlaceCardHtml).join("");
    bindCardEvents(container);
  }
  updateScrollSentinel();
}

function appendNextBatch() {
  if (state.isAppending || state.visibleCount >= state.filtered.length) return;
  state.isAppending = true;

  setTimeout(() => {
    const container = document.getElementById("placesList");
    const nextSlice = state.filtered.slice(state.visibleCount, state.visibleCount + PAGE_SIZE);
    if (nextSlice.length) {
      const wrapper = document.createElement("div");
      wrapper.innerHTML = nextSlice.map(buildPlaceCardHtml).join("");
      bindCardEvents(wrapper);
      while (wrapper.firstElementChild) {
        container.appendChild(wrapper.firstElementChild);
      }
      state.visibleCount += nextSlice.length;
    }
    state.isAppending = false;
    updateScrollSentinel();
  }, 150);
}

function initInfiniteScroll() {
  const sentinel = document.getElementById("scrollSentinel");
  if (!sentinel || typeof IntersectionObserver === "undefined") return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        appendNextBatch();
      }
    },
    { rootMargin: "260px 0px" }
  );
  observer.observe(sentinel);
}

// ==================== PLACE DETAIL MODAL ====================
function openPlaceDetail(placeId) {
  const p = state.places.find((x) => x.id === placeId);
  if (!p) return;
  state.selectedPlaceId = placeId;
  const meta = getCatMeta(p);

  document.getElementById("detailHeaderContent").innerHTML = `
    <div class="flex items-center gap-2 text-xs text-neutral-500 font-medium">
      <span>${esc(p.sub_category || meta.label)}</span>
      <span>·</span>
      <span>${esc(p.area)}</span>
    </div>
    <h2 class="font-bold text-lg text-black mt-0.5 leading-snug">${esc(p.name)}</h2>
    ${p.status === "warning" ? `<p class="text-[11px] font-medium text-neutral-700 bg-neutral-100 inline-block px-2.5 py-1 rounded-full mt-1.5">Cộng đồng báo địa điểm có thể đã đóng cửa</p>` : ""}
  `;

  let nearbyHtml = "";
  if (p.category === "fuel_ev") {
    const nearbyCafes = state.places
      .filter((x) => (x.category === "drink" || x.category === "food") && x.id !== p.id)
      .map((x) => ({ ...x, d: haversineKm(p.lat, p.lng, x.lat, x.lng) }))
      .filter((x) => x.d <= 1.5)
      .sort((a, b) => a.d - b.d)
      .slice(0, 3);

    const evState = p.ev_live_status || { state: "unknown", label: "Chưa có cập nhật" };
    nearbyHtml = `
      <div class="border border-neutral-200 rounded-2xl p-3.5 space-y-2.5">
        <div class="flex items-center justify-between text-xs">
          <span class="font-semibold text-neutral-800">Trạng thái hiện tại</span>
          <span class="font-semibold px-2.5 py-0.5 rounded-full bg-neutral-100 text-black">${esc(evState.label)}</span>
        </div>
        <div class="grid grid-cols-3 gap-1.5">
          <button data-ev="available" class="ev-status-btn ${evState.state === "available" ? "bg-black text-white" : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200"} rounded-xl py-1.5 text-xs font-semibold transition">Đang trống</button>
          <button data-ev="busy" class="ev-status-btn ${evState.state === "busy" ? "bg-black text-white" : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200"} rounded-xl py-1.5 text-xs font-semibold transition">Hơi đông</button>
          <button data-ev="broken" class="ev-status-btn ${evState.state === "broken" ? "bg-black text-white" : "bg-neutral-100 text-neutral-800 hover:bg-neutral-200"} rounded-xl py-1.5 text-xs font-semibold transition">Đang lỗi</button>
        </div>
      </div>
      ${
        nearbyCafes.length
          ? `<div class="border border-neutral-200 rounded-2xl p-3.5">
              <h4 class="text-xs font-semibold text-neutral-800 mb-2">Quán gần trạm (tiện ngồi chờ)</h4>
              <div class="divide-y divide-neutral-100">
                ${nearbyCafes
                  .map(
                    (c) => `
                  <button data-jump-id="${esc(c.id)}" class="jump-place w-full text-left py-2 flex items-center justify-between text-xs hover:opacity-70 transition">
                    <span class="font-medium text-black truncate">${esc(c.name)}</span>
                    <span class="text-neutral-400 font-medium shrink-0 ml-2">${formatDist(c.d)}</span>
                  </button>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
    `;
  }

  const menuHtml =
    p.menu_items && p.menu_items.length
      ? `<div>
          <h3 class="font-semibold text-xs uppercase tracking-wider text-neutral-400 mb-2">Menu gợi ý</h3>
          <div class="divide-y divide-neutral-100 border border-neutral-200 rounded-2xl px-3.5">
            ${p.menu_items
              .map(
                (m) => `
              <div class="flex items-center justify-between py-2.5 text-sm">
                <span class="font-medium text-black">${esc(m.dish_name)}</span>
                <span class="text-xs font-semibold text-neutral-600 shrink-0 ml-2">${formatPrice(m.price_min, m.price_max)}</span>
              </div>`
              )
              .join("")}
          </div>
        </div>`
      : "";

  const reviews = p.reviews || [];
  const reviewsHtml = `
    <div class="border-t border-neutral-100 pt-4">
      <div class="flex items-center justify-between mb-3">
        <h3 class="font-semibold text-xs uppercase tracking-wider text-neutral-400">Đánh giá (${reviews.length})</h3>
        ${p.review_count ? `<span class="text-xs font-bold text-black">★ ${p.avg_rating} / 5</span>` : ""}
      </div>

      <form id="reviewForm" class="border border-neutral-200 rounded-2xl p-3 space-y-2.5 mb-4">
        <div class="flex items-center gap-2">
          <input id="revAuthor" type="text" placeholder="Tên hiển thị (để trống = Ẩn danh)" class="flex-1 bg-neutral-100 rounded-xl px-3 py-1.5 text-xs outline-none focus:bg-white focus:ring-1 focus:ring-neutral-300" />
          <select id="revRating" class="bg-neutral-100 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-black outline-none">
            <option value="5">★ 5</option>
            <option value="4">★ 4</option>
            <option value="3">★ 3</option>
            <option value="2">★ 2</option>
            <option value="1">★ 1</option>
          </select>
        </div>
        <textarea id="revComment" rows="2" required placeholder="Viết cảm nhận thực tế của bạn..." class="w-full bg-neutral-100 rounded-xl p-2.5 text-xs outline-none focus:bg-white focus:ring-1 focus:ring-neutral-300"></textarea>
        <button type="submit" class="w-full bg-black hover:bg-neutral-800 text-white font-semibold py-2 rounded-xl text-xs transition">
          Đăng đánh giá
        </button>
      </form>

      <div class="divide-y divide-neutral-100">
        ${
          reviews.length
            ? (() => {
                const myVotes = getMyVotes();
                return reviews
                  .map((r) => {
                    const myVote = myVotes[r.id] || "";
                    const up = Number(r.upvotes || 0);
                    const down = Number(r.downvotes || 0);
                    const upCls = myVote === "up"
                      ? "bg-black text-white border-black"
                      : "bg-neutral-100 text-neutral-600 border-transparent hover:bg-neutral-200 hover:text-black";
                    const downCls = myVote === "down"
                      ? "bg-black text-white border-black"
                      : "bg-neutral-100 text-neutral-600 border-transparent hover:bg-neutral-200 hover:text-black";
                    return `
                <div class="py-3 flex gap-2.5">
                  <div class="w-7 h-7 rounded-full bg-neutral-100 border border-neutral-200 text-neutral-700 font-bold text-[11px] flex items-center justify-center shrink-0 uppercase">
                    ${esc((r.author_name || "A").slice(0, 1))}
                  </div>
                  <div class="flex-1 min-w-0">
                    <div class="flex items-center justify-between text-xs">
                      <span class="font-semibold text-black">${esc(r.author_name)}</span>
                      <span class="text-neutral-500 font-medium">★ ${r.rating}</span>
                    </div>
                    <p class="text-xs text-neutral-700 mt-1 leading-relaxed">${esc(r.comment)}</p>
                    <div class="flex items-center gap-1.5 mt-2">
                      <button type="button" data-vote-id="${esc(r.id)}" data-vote-dir="up" class="btn-vote-review inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition ${upCls}">
                        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>
                        <span>${up}</span>
                      </button>
                      <button type="button" data-vote-id="${esc(r.id)}" data-vote-dir="down" class="btn-vote-review inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition ${downCls}">
                        <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
                        <span>${down}</span>
                      </button>
                    </div>
                  </div>
                </div>`;
                  })
                  .join("");
              })()
            : `<p class="text-xs text-neutral-400 text-center py-4">Chưa có đánh giá nào.</p>`
        }
      </div>
    </div>
  `;

  const socialLinks = p.social_links || {};
  document.getElementById("detailBody").innerHTML = `
    <div class="space-y-1.5 text-xs text-neutral-600">
      <a href="${esc(p.google_maps_url)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1 text-sm text-black font-medium hover:underline">
        <span>${esc(p.address)}</span>
        <span class="text-neutral-400">↗</span>
      </a>
      <p>Giờ mở cửa: <span class="text-black font-medium">${esc(p.opening_hours || "Đang cập nhật")}</span></p>
      ${p.phone ? `<p>Điện thoại: <a href="tel:${esc(p.phone)}" class="text-black font-semibold underline">${esc(p.phone)}</a></p>` : ""}
      ${p.description ? `<p class="text-neutral-500 pt-1 leading-relaxed">${esc(p.description)}</p>` : ""}
    </div>

    <div class="grid grid-cols-3 gap-2">
      <a href="${esc(p.google_maps_url)}" target="_blank" rel="noopener" class="bg-black hover:bg-neutral-800 text-white font-semibold text-xs py-2.5 px-3 rounded-xl text-center transition">
        Google Maps ↗
      </a>
      ${
        p.phone
          ? `<a href="tel:${esc(p.phone)}" class="bg-neutral-100 hover:bg-neutral-200 text-black font-semibold text-xs py-2.5 px-3 rounded-xl text-center transition">Gọi điện</a>`
          : `<button disabled class="bg-neutral-50 text-neutral-300 font-semibold text-xs py-2.5 px-3 rounded-xl">Chưa có SĐT</button>`
      }
      <button id="btnOpenReport" class="bg-neutral-100 hover:bg-neutral-200 text-neutral-700 font-semibold text-xs py-2.5 px-3 rounded-xl transition">
        Báo lỗi
      </button>
    </div>

    ${
      socialLinks.facebook || socialLinks.tiktok
        ? `<div class="flex gap-2">
            ${socialLinks.facebook ? `<a href="${esc(socialLinks.facebook)}" target="_blank" rel="noopener" class="text-xs font-medium border border-neutral-200 hover:border-black text-black px-3 py-1.5 rounded-full transition">Facebook</a>` : ""}
            ${socialLinks.tiktok ? `<a href="${esc(socialLinks.tiktok)}" target="_blank" rel="noopener" class="text-xs font-medium border border-neutral-200 hover:border-black text-black px-3 py-1.5 rounded-full transition">TikTok</a>` : ""}
          </div>`
        : ""
    }

    ${nearbyHtml}
    ${menuHtml}
    ${reviewsHtml}
  `;

  document.getElementById("btnOpenReport").addEventListener("click", () => openReportModal(p));
  document.querySelectorAll(".jump-place").forEach((btn) =>
    btn.addEventListener("click", () => openPlaceDetail(btn.dataset.jumpId))
  );
  document.querySelectorAll(".ev-status-btn").forEach((btn) =>
    btn.addEventListener("click", async () => {
      try {
        await api.updateEvStatus(p.id, btn.dataset.ev);
        showToast("Đã cập nhật trạng thái trạm");
        await loadPlaces();
        openPlaceDetail(p.id);
      } catch (e) {
        showToast(e.message);
      }
    })
  );

  document.querySelectorAll(".btn-vote-review").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const revId = btn.dataset.voteId;
      const dir = btn.dataset.voteDir; // "up" | "down"
      const rev = (p.reviews || []).find((x) => x.id === revId);
      if (!rev) return;

      const votes = getMyVotes();
      const prev = votes[revId] || "";
      let upDelta = 0;
      let downDelta = 0;

      if (prev === dir) {
        // Bấm lại nút đang chọn -> hủy vote
        delete votes[revId];
        if (dir === "up") upDelta = -1;
        else downDelta = -1;
      } else {
        votes[revId] = dir;
        if (dir === "up") {
          upDelta = 1;
          if (prev === "down") downDelta = -1;
        } else {
          downDelta = 1;
          if (prev === "up") upDelta = -1;
        }
      }

      const curUp = Number(rev.upvotes || 0);
      const curDown = Number(rev.downvotes || 0);
      rev.upvotes = Math.max(0, curUp + upDelta);
      rev.downvotes = Math.max(0, curDown + downDelta);
      saveMyVotes(votes);
      openPlaceDetail(p.id);

      try {
        await api.voteReview(revId, upDelta, downDelta, curUp, curDown);
      } catch (err) {
        showToast(err.message);
      }
    })
  );

  document.getElementById("reviewForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api.createReview({
        place_id: p.id,
        author_name: document.getElementById("revAuthor").value,
        rating: Number(document.getElementById("revRating").value),
        comment: document.getElementById("revComment").value,
      });
      showToast("Đã đăng đánh giá");
      await loadPlaces();
      openPlaceDetail(p.id);
    } catch (err) {
      showToast(err.message);
    }
  });

  const modal = document.getElementById("detailModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  document.getElementById("btnWhatToEat").classList.add("hidden");
}

function closeModal(id) {
  const m = document.getElementById(id);
  m.classList.add("hidden");
  m.classList.remove("flex");
  const anyOpen = ["detailModal", "eatModal", "reportModal", "contributeModal"].some(
    (mid) => !document.getElementById(mid).classList.contains("hidden")
  );
  if (!anyOpen) {
    document.getElementById("btnWhatToEat").classList.remove("hidden");
  }
}

// ==================== HÔM NAY ĂN GÌ? ====================
function openEatModal(forceSurvey = false) {
  const modal = document.getElementById("eatModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  document.getElementById("btnWhatToEat").classList.add("hidden");

  const survey = getSurvey();
  if (!survey || forceSurvey) {
    renderEatSurvey(survey);
  } else {
    state.eatShownIds.clear();
    renderEatMatcher(survey);
  }
}

function renderEatSurvey(existing) {
  const excluded = existing?.excluded || [];
  const eatAnything = existing ? existing.eatAnything : true;
  const area = existing?.area || "all";
  const budget = existing?.budget || "all";

  document.getElementById("eatModalBody").innerHTML = `
    <form id="eatSurveyForm" class="space-y-5">
      <p class="text-xs text-neutral-500">Điền 1 lần duy nhất — tự lưu trên trình duyệt của bạn.</p>

      <div>
        <label class="block text-xs font-semibold text-black mb-1.5">Bạn không ăn được món gì?</label>
        <div class="relative">
          <button type="button" id="excludeDropdownBtn" class="w-full bg-neutral-100 hover:bg-neutral-200/70 rounded-xl px-3.5 py-2.5 text-xs font-medium text-black flex items-center justify-between transition">
            <span id="excludeSummaryText" class="truncate text-left">Ăn gì cũng được</span>
            <svg id="excludeChevron" class="w-4 h-4 text-neutral-500 shrink-0 transition-transform" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </button>

          <!-- Dropdown Checklist kéo cuộn -->
          <div id="excludeDropdownPanel" class="hidden mt-1.5 border border-neutral-200 rounded-2xl bg-white shadow-lg overflow-hidden">
            <div class="p-2 border-b border-neutral-100">
              <input id="excludeSearchInput" type="text" placeholder="Tìm nhanh (vd: hành, mắm tôm, chó...)" class="w-full bg-neutral-100 rounded-lg px-2.5 py-1.5 text-xs outline-none focus:bg-white focus:ring-1 focus:ring-neutral-300" />
            </div>
            <div id="excludeOptionsList" class="max-h-52 overflow-y-auto divide-y divide-neutral-100 custom-scroll">
              <label class="flex items-center justify-between px-3.5 py-2.5 hover:bg-neutral-50 cursor-pointer bg-neutral-50/70">
                <span class="text-xs font-semibold text-black">Ăn gì cũng được</span>
                <input type="checkbox" id="chkEatAnything" ${eatAnything ? "checked" : ""} class="w-4 h-4 accent-black rounded cursor-pointer" />
              </label>
              ${EXCLUDE_OPTIONS.map(
                (opt) => `
                <label data-opt-label="${esc(normalizeVi(opt.label))}" class="exclude-row flex items-center justify-between px-3.5 py-2.5 hover:bg-neutral-50 cursor-pointer">
                  <span class="text-xs text-neutral-800">${esc(opt.label)}</span>
                  <input type="checkbox" name="exclude" value="${opt.id}" ${!eatAnything && excluded.includes(opt.id) ? "checked" : ""} class="exclude-chk w-4 h-4 accent-black rounded cursor-pointer" />
                </label>`
              ).join("")}
            </div>
          </div>

          <!-- Selected Tags Preview -->
          <div id="excludeSelectedChips" class="flex flex-wrap gap-1.5 mt-2"></div>
        </div>
      </div>

      <div>
        <label class="block text-xs font-semibold text-black mb-1.5">Khu vực ưu tiên</label>
        <select id="surveyArea" class="w-full bg-neutral-100 rounded-xl px-3 py-2.5 text-xs font-medium text-black outline-none">
          <option value="all" ${area === "all" ? "selected" : ""}>Tất cả Hải Dương cũ</option>
          ${AREAS.map((a) => `<option value="${a}" ${area === a ? "selected" : ""}>${a}</option>`).join("")}
        </select>
      </div>

      <div>
        <label class="block text-xs font-semibold text-black mb-1.5">Mức giá</label>
        <div class="grid grid-cols-2 gap-1.5 text-xs font-semibold">
          ${[
            ["all", "Tất cả"],
            ["low", "Dưới 50k"],
            ["mid", "50k – 100k"],
            ["high", "Trên 100k"],
          ]
            .map(
              ([val, lbl]) => `
            <label class="cursor-pointer">
              <input type="radio" name="budget" value="${val}" ${budget === val ? "checked" : ""} class="hidden peer" />
              <span class="block text-center py-2 rounded-xl border border-neutral-200 text-neutral-700 peer-checked:bg-black peer-checked:text-white peer-checked:border-black transition">${lbl}</span>
            </label>`
            )
            .join("")}
        </div>
      </div>

      <button type="submit" class="w-full bg-black hover:bg-neutral-800 text-white font-semibold py-3 rounded-2xl text-sm transition">
        Lưu & Gợi ý món ngay
      </button>
    </form>
  `;

  const chkAnything = document.getElementById("chkEatAnything");
  const excludeChks = [...document.querySelectorAll(".exclude-chk")];
  const ddBtn = document.getElementById("excludeDropdownBtn");
  const ddPanel = document.getElementById("excludeDropdownPanel");
  const ddChevron = document.getElementById("excludeChevron");
  const ddSearch = document.getElementById("excludeSearchInput");
  const summaryEl = document.getElementById("excludeSummaryText");
  const chipsEl = document.getElementById("excludeSelectedChips");

  function refreshExcludeUI() {
    const selectedIds = excludeChks.filter((c) => c.checked).map((c) => c.value);
    if (chkAnything.checked || selectedIds.length === 0) {
      summaryEl.textContent = "Ăn gì cũng được";
      chipsEl.innerHTML = `<span class="text-[11px] bg-black text-white px-2.5 py-0.5 rounded-full font-medium">Ăn gì cũng được</span>`;
    } else {
      summaryEl.textContent = `Đã chọn ${selectedIds.length} món không ăn`;
      chipsEl.innerHTML = selectedIds
        .map((id) => {
          const opt = EXCLUDE_OPTIONS.find((o) => o.id === id);
          return `<span class="text-[11px] bg-neutral-100 border border-neutral-200 text-neutral-800 px-2.5 py-0.5 rounded-full font-medium">${esc(opt ? opt.label : id)}</span>`;
        })
        .join("");
    }
  }

  ddBtn.addEventListener("click", () => {
    const isHidden = ddPanel.classList.toggle("hidden");
    ddChevron.style.transform = isHidden ? "" : "rotate(180deg)";
  });

  ddSearch.addEventListener("input", (e) => {
    const q = normalizeVi(e.target.value.trim());
    document.querySelectorAll(".exclude-row").forEach((row) => {
      row.classList.toggle("hidden", Boolean(q && !row.dataset.optLabel.includes(q)));
    });
  });

  chkAnything.addEventListener("change", () => {
    if (chkAnything.checked) excludeChks.forEach((c) => (c.checked = false));
    refreshExcludeUI();
  });
  excludeChks.forEach((c) =>
    c.addEventListener("change", () => {
      if (c.checked) chkAnything.checked = false;
      else if (!excludeChks.some((x) => x.checked)) chkAnything.checked = true;
      refreshExcludeUI();
    })
  );
  refreshExcludeUI();

  document.getElementById("eatSurveyForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const selExcluded = [...excludeChks].filter((x) => x.checked).map((x) => x.value);
    const profile = {
      eatAnything: chkAnything.checked || selExcluded.length === 0,
      excluded: chkAnything.checked ? [] : selExcluded,
      area: document.getElementById("surveyArea").value,
      budget: document.querySelector('input[name="budget"]:checked').value,
    };
    saveSurvey(profile);
    state.eatShownIds.clear();
    renderEatMatcher(profile);
  });
}

function getMatchingDishes(profile) {
  const candidates = [];
  state.places.forEach((place) => {
    if (place.category !== "food" || place.status === "closed") return;
    if (profile.area !== "all" && place.area !== profile.area) return;

    (place.menu_items || []).forEach((dish) => {
      const tags = dish.tags || [];
      if (!profile.eatAnything && profile.excluded.some((ex) => tags.includes(ex))) return;

      const price = dish.price_min || dish.price_max || 0;
      if (profile.budget === "low" && price > 50000) return;
      if (profile.budget === "mid" && (price < 45000 || price > 110000)) return;
      if (profile.budget === "high" && price < 90000) return;

      if (state.eatMealFilter !== "all" && tags.length && !tags.includes(state.eatMealFilter)) {
        const hasMealTag = tags.some((t) => ["sang", "trua", "toi", "khuya"].includes(t));
        if (hasMealTag) return;
      }

      candidates.push({ dish, place });
    });
  });
  return candidates;
}

function renderEatMatcher(profile) {
  const allCandidates = getMatchingDishes(profile);
  let pool = allCandidates.filter((c) => !state.eatShownIds.has(c.dish.id));
  if (!pool.length && allCandidates.length) {
    state.eatShownIds.clear();
    pool = allCandidates;
  }

  const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  if (pick) state.eatShownIds.add(pick.dish.id);

  const mealPills = [
    ["all", "Tất cả"],
    ["sang", "Sáng"],
    ["trua", "Trưa"],
    ["toi", "Tối"],
    ["khuya", "Khuya"],
  ]
    .map(
      ([val, lbl]) => `
      <button data-meal="${val}" class="meal-pill px-3 py-1 rounded-full text-xs font-semibold transition ${
        state.eatMealFilter === val ? "bg-black text-white" : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
      }">${lbl}</button>`
    )
    .join("");

  const profileSummary = profile.eatAnything
    ? "Ăn gì cũng được"
    : `Kiêng ${profile.excluded.length} món`;

  document.getElementById("eatModalBody").innerHTML = `
    <div class="space-y-4">
      <div class="flex items-center justify-between text-xs bg-neutral-100 px-3.5 py-2 rounded-xl">
        <span class="text-neutral-600 truncate">${esc(profileSummary)} · ${profile.area === "all" ? "Toàn Hải Dương" : esc(profile.area)}</span>
        <button id="btnEditSurvey" class="text-black font-semibold shrink-0 ml-2 underline">Sửa</button>
      </div>

      <div class="flex flex-wrap gap-1.5 justify-center">${mealPills}</div>

      ${
        pick
          ? `<div class="border border-neutral-200 rounded-3xl p-5 text-center space-y-4">
              <div>
                <p class="text-[11px] font-semibold text-neutral-400 uppercase tracking-widest">Gợi ý hôm nay</p>
                <h3 class="text-2xl font-bold text-black mt-1.5 tracking-tight">${esc(pick.dish.dish_name)}</h3>
                <p class="text-sm font-semibold text-neutral-600 mt-1">${formatPrice(pick.dish.price_min, pick.dish.price_max)}</p>
              </div>
              <div class="bg-neutral-50 rounded-2xl p-3.5 text-left text-xs border border-neutral-100 space-y-1">
                <p class="font-semibold text-black text-sm">${esc(pick.place.name)}</p>
                <a href="${esc(pick.place.google_maps_url)}" target="_blank" rel="noopener" class="text-neutral-600 hover:text-black hover:underline inline-block">${esc(pick.place.address)} ↗</a>
                ${pick.place.phone ? `<p class="text-black font-medium pt-0.5">${esc(pick.place.phone)}</p>` : ""}
              </div>
              <div class="grid grid-cols-2 gap-2">
                <button id="btnNextDish" class="bg-neutral-100 hover:bg-neutral-200 text-black font-semibold py-2.5 rounded-xl text-xs transition">
                  Đổi món khác
                </button>
                <button id="btnGoToDishPlace" class="bg-black hover:bg-neutral-800 text-white font-semibold py-2.5 rounded-xl text-xs transition">
                  Xem quán & Chỉ đường
                </button>
              </div>
              <button id="btnShareGroup" class="w-full text-xs font-medium text-neutral-500 hover:text-black transition">
                Copy tin nhắn rủ bạn đi ăn
              </button>
            </div>`
          : `<div class="text-center py-8 space-y-3">
              <p class="font-semibold text-sm text-black">Không có món khớp bộ lọc này</p>
              <button id="btnResetMeal" class="bg-black text-white text-xs font-semibold px-4 py-2 rounded-full">Xem tất cả món</button>
            </div>`
      }
    </div>
  `;

  document.getElementById("btnEditSurvey").addEventListener("click", () => renderEatSurvey(profile));
  document.querySelectorAll(".meal-pill").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.eatMealFilter = btn.dataset.meal;
      state.eatShownIds.clear();
      renderEatMatcher(profile);
    })
  );

  if (pick) {
    document.getElementById("btnNextDish").addEventListener("click", () => renderEatMatcher(profile));
    document.getElementById("btnGoToDishPlace").addEventListener("click", () => {
      closeModal("eatModal");
      openPlaceDetail(pick.place.id);
    });
    document.getElementById("btnShareGroup").addEventListener("click", () => {
      const msg = `Hôm nay ăn gì? Chốt món "${pick.dish.dish_name}" (${formatPrice(pick.dish.price_min, pick.dish.price_max)}) tại ${pick.place.name} — ${pick.place.address}. Google Maps: ${pick.place.google_maps_url}`;
      navigator.clipboard?.writeText(msg);
      showToast("Đã copy lời mời");
    });
  } else {
    document.getElementById("btnResetMeal")?.addEventListener("click", () => {
      state.eatMealFilter = "all";
      profile.area = "all";
      profile.budget = "all";
      saveSurvey(profile);
      renderEatMatcher(profile);
    });
  }
}

// ==================== REPORT MODAL ====================
function openReportModal(place) {
  document.getElementById("reportPlaceId").value = place.id;
  document.getElementById("reportPlaceName").textContent = place.name;
  document.getElementById("reportNote").value = "";
  const m = document.getElementById("reportModal");
  m.classList.remove("hidden");
  m.classList.add("flex");
}

function openContributeModal(prefillName = "") {
  document.getElementById("ctName").value = prefillName;
  document.getElementById("ctAddress").value = "";
  document.getElementById("ctSub").value = "";
  document.getElementById("ctPhone").value = "";
  if (state.category !== "all") {
    document.getElementById("ctCat").value = state.category;
  }
  const m = document.getElementById("contributeModal");
  m.classList.remove("hidden");
  m.classList.add("flex");
  document.getElementById("btnWhatToEat").classList.add("hidden");
}

// ==================== BOOTSTRAP ====================
function bindGlobalEvents() {
  document.querySelectorAll(".cat-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cat-tab").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.category = btn.dataset.cat;
      applyFilters();
    });
  });

  document.getElementById("searchInput").addEventListener("input", (e) => {
    state.search = e.target.value;
    applyFilters();
  });

  document.getElementById("areaFilter").addEventListener("change", (e) => {
    state.area = e.target.value;
    applyFilters();
  });

  document.getElementById("btnResetHome").addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.getElementById("btnLocateMe").addEventListener("click", () => {
    if (!navigator.geolocation) return showToast("Trình duyệt không hỗ trợ định vị");
    showToast("Đang tìm vị trí của bạn...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.userCoords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        applyFilters();
        showToast("Đã sắp xếp các địa điểm gần bạn nhất");
      },
      () => showToast("Chưa cấp quyền vị trí")
    );
  });

  document.getElementById("btnWhatToEat").addEventListener("click", () => openEatModal(false));
  document.getElementById("btnOpenContribute").addEventListener("click", () => openContributeModal(""));
  document.getElementById("closeDetailModal").addEventListener("click", () => closeModal("detailModal"));
  document.getElementById("closeEatModal").addEventListener("click", () => closeModal("eatModal"));
  document.getElementById("closeReportModal").addEventListener("click", () => closeModal("reportModal"));
  document.getElementById("closeContributeModal").addEventListener("click", () => closeModal("contributeModal"));

  document.getElementById("contributeForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const res = await api.contributePlace({
        name: document.getElementById("ctName").value,
        category: document.getElementById("ctCat").value,
        area: document.getElementById("ctArea").value,
        address: document.getElementById("ctAddress").value,
        sub_category: document.getElementById("ctSub").value,
        phone: document.getElementById("ctPhone").value,
      });
      closeModal("contributeModal");
      showToast(`Đã thêm "${res.place.name}" vào Siêu Độc Hiêu`);
      await loadPlaces();
    } catch (err) {
      showToast(err.message);
    }
  });

  document.getElementById("reportForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const placeId = document.getElementById("reportPlaceId").value;
    const reportType = document.querySelector('input[name="report_type"]:checked').value;
    const note = document.getElementById("reportNote").value;
    try {
      const res = await api.createReport({ place_id: placeId, report_type: reportType, note });
      closeModal("reportModal");
      showToast(res.auto_warning ? "Đã tự động gắn cảnh báo đóng cửa" : "Đã gửi báo cáo cập nhật");
      await loadPlaces();
      if (state.selectedPlaceId === placeId) openPlaceDetail(placeId);
    } catch (err) {
      showToast(err.message);
    }
  });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

bindGlobalEvents();
initInfiniteScroll();
loadPlaces();
