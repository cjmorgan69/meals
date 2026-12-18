// Consent page for "Connect an app" (Supabase Auth OAuth server). When Claude, or another app,
// asks to use Recipe Planner, Supabase sends you here with ?authorization_id=... You sign in
// (if you aren't already), see who is asking and what they get, then press Allow or Deny.
//
// It uses a newer supabase-js than the rest of the app, because the consent calls arrived in
// 2.120. Both versions keep the sign-in in the same place, so being signed in to the app here
// counts here too.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.120.1";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { h, mount } from "./ui.js";

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
const root = document.getElementById("app");
const authId = new URLSearchParams(location.search).get("authorization_id") || "";
// Apps we expect to connect. Anything else gets a clear warning before you allow it.
const KNOWN_HOSTS = ["claude.ai", "claude.com"];

const go = (url) => location.assign(url);
const fail = (msg) => mount(root, h("div", {}, h("h1", {}, "Recipe Planner"), h("div.card", {}, h("p.error", { role: "alert" }, msg), h("p", {}, h("a", { href: "./" }, "Open Recipe Planner")))));

function signIn(note = "") {
  const email = h("input", { type: "email", id: "em", autocomplete: "email", required: true });
  const pass = h("input", { type: "password", id: "pw", autocomplete: "current-password", required: true });
  const err = h("p.error", { role: "alert" }, note);
  const btn = h("button.btn.primary", { type: "submit" }, "Sign in");
  mount(root, h("div", {},
    h("h1", {}, "Recipe Planner"),
    h("p.hint", {}, "Sign in to connect an app to your recipes and meal plan."),
    h("div.card", {}, h("form", {
      onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true; err.textContent = "";
        const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        btn.disabled = false;
        if (error) { err.textContent = error.message; return; }
        show();
      },
    },
      h("div.field", {}, h("label", { for: "em" }, "Email"), email),
      h("div.field", {}, h("label", { for: "pw" }, "Password"), pass),
      err, h("div.row", {}, btn)))));
}

async function decide(action, buttons) {
  buttons.forEach((b) => (b.disabled = true));
  const call = action === "approve" ? sb.auth.oauth.approveAuthorization : sb.auth.oauth.denyAuthorization;
  const { data, error } = await call(authId, { skipBrowserRedirect: true });
  if (error || !data?.redirect_url) { buttons.forEach((b) => (b.disabled = false)); return fail(error?.message || "That didn't work. Try connecting again from the app that asked."); }
  go(data.redirect_url);
}

async function show() {
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(authId)) return fail("This link is missing its request. Start connecting again from the app that asked.");
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return signIn();

  const { data, error } = await sb.auth.oauth.getAuthorizationDetails(authId);
  if (error) return fail(/expired|not found/i.test(error.message) ? "This request has expired. Start connecting again from the app that asked." : error.message);
  if (data && !("authorization_id" in data) && data.redirect_url) return go(data.redirect_url); // already allowed before

  let host = "";
  try { host = new URL(data.redirect_uri).hostname; } catch { /* shown as unknown */ }
  const known = KNOWN_HOSTS.some((k) => host === k || host.endsWith("." + k));
  const name = data.client?.name || data.client?.client_name || "An app";
  const allow = h("button.btn.primary", { type: "button" }, "Allow");
  const deny = h("button.btn", { type: "button" }, "Deny");
  allow.onclick = () => decide("approve", [allow, deny]);
  deny.onclick = () => decide("deny", [allow, deny]);

  mount(root, h("div", {},
    h("h1", {}, "Connect to Recipe Planner"),
    h("div.card", {},
      known ? null : h("p.warn", {}, `This request will send you back to ${host || "an unknown address"}, not to Claude. Only allow it if you started it yourself.`),
      h("p", {}, h("strong", {}, name), ` (${host || "unknown"}) wants to use your Recipe Planner. It will be able to:`),
      h("ul", {},
        h("li", {}, "see your household's recipes, meal plan and shopping list"),
        h("li", {}, "add, move, mark or remove planned meals"),
        h("li", {}, "build the shopping list, add items and tick them")),
      h("p.hint", {}, "It can't delete recipes, change your account or see anyone else's data. You can disconnect it at any time in that app's settings."),
      h("p.who", {}, `Signed in as ${data.user?.email ?? "you"}. `, h("a", { href: "#", onclick: async (e) => { e.preventDefault(); await sb.auth.signOut({ scope: "local" }); signIn(); } }, "Not you?")),
      h("div.row", {}, allow, deny))));
}

show().catch((e) => fail(e?.message || "Something went wrong."));
