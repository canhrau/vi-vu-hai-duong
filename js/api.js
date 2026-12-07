import { APP_CONFIG } from "./config.js";

const useSupabase = Boolean(APP_CONFIG.SUPABASE_URL && APP_CONFIG.SUPABASE_ANON_KEY);

function sbHeaders(extra = {}) {
  return {
    "Content-Type": "application/json",
    apikey: APP_CONFIG.SUPABASE_ANON_KEY,
    Authorization: `Bearer ${APP_CONFIG.SUPABASE_ANON_KEY}`,
    ...extra,
  };
}

async function sbFetch(path, options = {}) {
  const base = APP_CONFIG.SUPABASE_URL.replace(/\/+$/, "");
  const res = await fetch(`${base}/rest/v1/${path}`, {
    ...options,
    headers: sbHeaders(options.headers || {}),
  });
  if (res.status === 204) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || "Lỗi kết nối Supabase.");
  }
  return data;
}

async function localRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Có lỗi xảy ra, vui lòng thử lại.");
  }
  return data;
}

export const api = {
  async getPlaces(category = "all") {
    if (!useSupabase) {
      return localRequest(`/api/places?category=${encodeURIComponent(category)}`);
    }
    const catFilter = category && category !== "all" ? `&category=eq.${encodeURIComponent(category)}` : "";
    const [places, menus, reviews, reports] = await Promise.all([
      sbFetch(`places?select=*${catFilter}&order=created_at.desc`),
      sbFetch("menu_items?select=*"),
      sbFetch("reviews?select=*&order=created_at.desc"),
      sbFetch("place_reports?select=place_id,report_type"),
    ]);

    const menuByPlace = {};
    menus.forEach((m) => (menuByPlace[m.place_id] = menuByPlace[m.place_id] || []).push(m));
    const revByPlace = {};
    reviews.forEach((r) => (revByPlace[r.place_id] = revByPlace[r.place_id] || []).push(r));
    const repByPlace = {};
    reports.forEach((r) => (repByPlace[r.place_id] = (repByPlace[r.place_id] || 0) + 1));

    const merged = places.map((p) => {
      const revs = revByPlace[p.id] || [];
      return {
        ...p,
        menu_items: menuByPlace[p.id] || [],
        reviews: revs,
        review_count: revs.length,
        avg_rating: revs.length ? Math.round((revs.reduce((s, x) => s + x.rating, 0) / revs.length) * 10) / 10 : 0,
        report_count: repByPlace[p.id] || 0,
      };
    });
    return { places: merged };
  },

  async createReview(payload) {
    if (!useSupabase) {
      return localRequest("/api/reviews", { method: "POST", body: JSON.stringify(payload) });
    }
    const [created] = await sbFetch("reviews", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        place_id: payload.place_id,
        author_name: (payload.author_name || "").trim() || "Khách ẩn danh",
        rating: Math.max(1, Math.min(5, Number(payload.rating || 5))),
        comment: (payload.comment || "").trim(),
      }),
    });
    return { ok: true, review: created };
  },

  async voteReview(reviewId, upDelta, downDelta, currentUp = 0, currentDown = 0) {
    if (!useSupabase) {
      return localRequest(`/api/reviews/${encodeURIComponent(reviewId)}/vote`, {
        method: "POST",
        body: JSON.stringify({ up_delta: upDelta, down_delta: downDelta }),
      });
    }
    const nextUp = Math.max(0, Number(currentUp || 0) + Number(upDelta || 0));
    const nextDown = Math.max(0, Number(currentDown || 0) + Number(downDelta || 0));
    await sbFetch(`reviews?id=eq.${encodeURIComponent(reviewId)}`, {
      method: "PATCH",
      body: JSON.stringify({ upvotes: nextUp, downvotes: nextDown }),
    });
    return { ok: true, upvotes: nextUp, downvotes: nextDown };
  },

  async createReport(payload) {
    if (!useSupabase) {
      return localRequest("/api/reports", { method: "POST", body: JSON.stringify(payload) });
    }
    const [created] = await sbFetch("place_reports", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        place_id: payload.place_id,
        report_type: payload.report_type,
        note: (payload.note || "").trim(),
      }),
    });
    let auto_warning = false;
    if (payload.report_type === "reopened") {
      await sbFetch(`places?id=eq.${encodeURIComponent(payload.place_id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "open" }),
      });
    } else if (payload.report_type === "closed") {
      const closedReps = await sbFetch(
        `place_reports?select=id&place_id=eq.${encodeURIComponent(payload.place_id)}&report_type=eq.closed`
      );
      if (closedReps.length >= 3) {
        await sbFetch(`places?id=eq.${encodeURIComponent(payload.place_id)}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "warning" }),
        });
        auto_warning = true;
      }
    }
    return { ok: true, report: created, auto_warning };
  },

  async updateEvStatus(placeId, state) {
    if (!useSupabase) {
      return localRequest(`/api/places/${encodeURIComponent(placeId)}/ev-status`, {
        method: "POST",
        body: JSON.stringify({ state }),
      });
    }
    const labels = { available: "Đang trống", busy: "Hơi đông", broken: "Đang bảo trì / Lỗi" };
    const ev_live_status = { state, label: labels[state] || "Đang trống", updated_at: new Date().toISOString() };
    await sbFetch(`places?id=eq.${encodeURIComponent(placeId)}`, {
      method: "PATCH",
      body: JSON.stringify({ ev_live_status }),
    });
    return { ok: true, ev_live_status };
  },

  async contributePlace(payload) {
    if (!useSupabase) {
      return localRequest("/api/contribute", { method: "POST", body: JSON.stringify(payload) });
    }
    const name = (payload.name || "").trim();
    const address = (payload.address || "").trim();
    const q = encodeURIComponent(`${name}, ${address}`);
    const [created] = await sbFetch("places", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        name,
        category: payload.category || "food",
        sub_category: (payload.sub_category || "").trim() || "Địa điểm cộng đồng",
        area: payload.area || "TP. Hải Dương",
        address,
        lat: 20.9373,
        lng: 106.3146,
        google_maps_url: `https://www.google.com/maps/search/?api=1&query=${q}`,
        phone: (payload.phone || "").trim(),
        opening_hours: "Đang cập nhật",
        status: "open",
        description: "Được cộng đồng Vi Vu Hải Dương đóng góp.",
        source: "community",
      }),
    });
    return { ok: true, place: created };
  },
};
