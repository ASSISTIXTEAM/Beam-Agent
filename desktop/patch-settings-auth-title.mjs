/**
 * Settings UX fixes:
 * 1) Profile/Account: left-aligned identity + rich account actions — no dump, no limits teaser
 * 2) Modal nav title follows left-nav selection (General→Settings, Profile, Limits, Voice)
 *
 * Applies to runtime + dist @assistix trees + web frontend injectors + snapshot.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = "C:/Beam-Agent";
const TREES = [
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix"),
];
const WEBS = [
  path.join(ROOT, "runtime/app/beam/node_modules/@assistix/beam-web-frontend/dist"),
  path.join(ROOT, "dist/Beam-Agent/resources/app/beam/node_modules/@assistix/beam-web-frontend/dist"),
  path.join(ROOT, "desktop/_good-frontend-snapshot"),
];

const ACCOUNT_MARKER = "/* beam-assistix-account-panel */";
const RICH_MARKER = "data-beam-assistix-profile-rich";
const SIMPLE_MARKER = "data-beam-assistix-profile-simple";
const TITLE_MARKER = "/* beam-settings-dynamic-title */";
const HTML_STATUS_MARKER = "/* beam-assistix-status-publish */";
const HTML_LOGIN_MARKER = "/* beam-assistix-login-event */";
const PROFILE_CSS_MARKER = "/* ===== BEAM settings profile simple ===== */";
const PROFILE_CSS_MARKER_LEGACY = "/* ===== BEAM settings profile dense ===== */";
const DUMP_MARKERS = ["Session device", "Last sign-in", "Persists on this device", "denseRow(", "Статус email"];
const PROFILE_LIMITS_MARKERS = ["Weekly quotas", "Лимиты недели", "openLimitsSection", "quotasTeaser"];
const COOL_ROUND = path.join(ROOT, "desktop/_coolicons_svg/package/duocolor/round");

function coolIconInner(name) {
  const p = path.join(COOL_ROUND, `${name}.svg`);
  const raw = fs.readFileSync(p, "utf8");
  return raw
    .replace(/<\?xml[^>]*>/i, "")
    .replace(/<svg[^>]*>/i, "")
    .replace(/<\/svg>/i, "")
    .trim();
}

function buildAssistixHook() {
  return `const signedIn = state?.status === "credential-stored";
			${ACCOUNT_MARKER}
			const [assistixSnap, setAssistixSnap] = (0, react.useState)(() => {
				try {
					return typeof window !== "undefined" ? window.__beamAssistixStatus || null : null;
				} catch {
					return null;
				}
			});
			const [assistixFlash, setAssistixFlash] = (0, react.useState)("");
			(0, react.useEffect)(() => {
				const sync = () => {
					try {
						setAssistixSnap(window.__beamAssistixStatus || null);
					} catch {}
				};
				sync();
				window.addEventListener("beam:assistix-updated", sync);
				return () => {
					window.removeEventListener("beam:assistix-updated", sync);
				};
			}, []);
			(0, react.useEffect)(() => {
				if (!assistixFlash) return;
				const t = setTimeout(() => setAssistixFlash(""), 1600);
				return () => clearTimeout(t);
			}, [assistixFlash]);
			const assistixUser = assistixSnap?.signedIn && assistixSnap?.user ? assistixSnap.user : null;
			const assistixSigned = !!assistixUser;
			const openAssistixLogin = () => {
				try {
					window.dispatchEvent(new CustomEvent("beam:assistix-login"));
				} catch {}
			};
			const copyAssistixText = async (value, okLabel) => {
				const text = String(value || "").trim();
				if (!text) return;
				try {
					if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
					else {
						const ta = document.createElement("textarea");
						ta.value = text;
						ta.style.position = "fixed";
						ta.style.opacity = "0";
						document.body.appendChild(ta);
						ta.select();
						document.execCommand("copy");
						ta.remove();
					}
					setAssistixFlash(okLabel || "OK");
				} catch {}
			};
			const refreshAssistix = async () => {
				setBusy(true);
				try {
					if (typeof window.__beamRefreshAssistix === "function") {
						await window.__beamRefreshAssistix({ force: true, allowSignOut: true });
					} else {
						const r = await fetch("http://127.0.0.1:17865/assistix/status");
						const data = await r.json();
						window.__beamAssistixStatus = data;
						window.dispatchEvent(new CustomEvent("beam:assistix-updated"));
					}
					try { window.dispatchEvent(new CustomEvent("beam:refresh-limits")); } catch {}
					setAssistixFlash("");
				} catch {}
				setBusy(false);
			};
			const logoutAssistix = async () => {
				setBusy(true);
				try {
					await fetch("http://127.0.0.1:17865/assistix/logout", { method: "POST" });
				} catch {}
				try {
					window.__beamAssistixStatus = { signedIn: false, user: null, quotas: (assistixSnap && assistixSnap.quotas) || {} };
					window.dispatchEvent(new CustomEvent("beam:assistix-updated"));
					window.dispatchEvent(new CustomEvent("beam:refresh-limits"));
					if (typeof window.__beamRefreshAssistix === "function") window.__beamRefreshAssistix({ force: true, allowSignOut: true });
				} catch {}
				setBusy(false);
			};
			const switchAssistixAccount = async () => {
				setBusy(true);
				try {
					await fetch("http://127.0.0.1:17865/assistix/logout", { method: "POST" });
				} catch {}
				try {
					window.__beamAssistixStatus = { signedIn: false, user: null, quotas: (assistixSnap && assistixSnap.quotas) || {} };
					window.dispatchEvent(new CustomEvent("beam:assistix-updated"));
					window.dispatchEvent(new CustomEvent("beam:refresh-limits"));
					if (typeof window.__beamRefreshAssistix === "function") window.__beamRefreshAssistix({ force: true, allowSignOut: true });
				} catch {}
				setBusy(false);
				openAssistixLogin();
			};
			/* beam-assistix-account-panel-end */
			(0, react.useEffect)(() => () => {
				releasePage.current?.();
				releasePage.current = void 0;
			}, []);`;
}

function buildAssistixPanel() {
  const cool = {
    externalLink: coolIconInner("external-link"),
    user: coolIconInner("user"),
    mail: coolIconInner("mail"),
    idCard: coolIconInner("id-card"),
    reload: coolIconInner("reload"),
    switchAcc: coolIconInner("arrow-left-right"),
    logout: coolIconInner("log-out"),
    mailWarn: coolIconInner("mail-warning"),
  };
  return `if (!signedIn && !active) {
				if (assistixSigned) {
					const axName = assistixUser.display_name || assistixUser.name || "ASSISTIX";
					const axEmail = assistixUser.email || "";
					const axId = assistixUser.id_user_id || assistixUser.id || assistixUser.user_id || "";
					const axAvatar = assistixUser.avatar_url ? {
						status: "ready",
						url: String(assistixUser.avatar_url)
					} : void 0;
					const ru = ((typeof document !== "undefined") && (((document.documentElement.lang || "").toLowerCase().startsWith("ru")) || document.documentElement.dataset.beamLang === "ru"));
					const verified = !!assistixUser.email_verified;
					const verifiedLabel = verified ? (ru ? "Подтверждён" : "Verified") : (ru ? "Не подтверждён" : "Unverified");
					const coolSvg = (name, html, size = 16) => (0, react_jsx_runtime.jsx)("svg", {
						"data-beam-cool": "1",
						"data-cool-name": name,
						viewBox: "0 0 24 24",
						width: size,
						height: size,
						fill: "none",
						xmlns: "http://www.w3.org/2000/svg",
						"aria-hidden": "true",
						className: "beam-profile-btn-ico",
						dangerouslySetInnerHTML: {
							__html: html
						}
					});
					const btnClass = AccountSection_module_css_default.linkButton + " beam-profile-btn";
					const rowCopy = (title, desc) => (0, react_jsx_runtime.jsxs)("div", {
						className: "beam-profile-row-copy",
						children: [(0, react_jsx_runtime.jsx)("div", {
							className: "beam-profile-row-title",
							children: title
						}), (0, react_jsx_runtime.jsx)("div", {
							className: "beam-profile-row-desc",
							children: desc
						})]
					});
					const pillKids = (name, html, label) => [coolSvg(name, html, 16), (0, react_jsx_runtime.jsx)("span", {
						children: label
					})];
					const segKids = (name, html, label) => [coolSvg(name, html, 18), (0, react_jsx_runtime.jsx)("span", {
						className: "beam-profile-seg-label",
						children: label
					})];
					const rows = [];
					rows.push((0, react_jsx_runtime.jsxs)("div", {
						className: "beam-profile-row",
						children: [rowCopy("ASSISTIX ID", ru ? "Портал идентификации ASSISTIX" : "ASSISTIX identity portal"), (0, react_jsx_runtime.jsxs)("a", {
							className: btnClass,
							href: "https://id.assistix.org/",
							target: "_blank",
							rel: "noopener noreferrer",
							children: pillKids("external-link", ${JSON.stringify(cool.externalLink)}, ru ? "Открыть" : "Open")
						})]
					}, "open-id"));
					rows.push((0, react_jsx_runtime.jsxs)("div", {
						className: "beam-profile-row",
						children: [rowCopy(ru ? "Аккаунт" : "Account", ru ? "Профиль и безопасность на ASSISTIX ID" : "Profile and security on ASSISTIX ID"), (0, react_jsx_runtime.jsxs)("a", {
							className: btnClass,
							href: "https://id.assistix.org/profile/",
							target: "_blank",
							rel: "noopener noreferrer",
							children: pillKids("user", ${JSON.stringify(cool.user)}, ru ? "Управление" : "Manage")
						})]
					}, "manage"));
					if (!verified) {
						rows.push((0, react_jsx_runtime.jsxs)("div", {
							className: "beam-profile-row",
							children: [rowCopy(ru ? "Email" : "Email", ru ? "Подтвердите адрес для полного доступа" : "Confirm your email for full access"), (0, react_jsx_runtime.jsxs)("a", {
								className: btnClass + " beam-profile-btn-warn",
								href: "https://id.assistix.org/profile/",
								target: "_blank",
								rel: "noopener noreferrer",
								children: pillKids("mail-warning", ${JSON.stringify(cool.mailWarn)}, ru ? "Подтвердить" : "Confirm")
							})]
						}, "confirm-email"));
					}
					const segItems = [];
					if (axEmail) {
						segItems.push((0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: "beam-profile-seg",
							disabled: busy,
							onClick: () => {
								copyAssistixText(axEmail, ru ? "Email скопирован" : "Email copied");
							},
							children: segKids("mail", ${JSON.stringify(cool.mail)}, ru ? "Email" : "Email")
						}, "copy-email"));
					}
					if (axId) {
						segItems.push((0, react_jsx_runtime.jsxs)("button", {
							type: "button",
							className: "beam-profile-seg",
							disabled: busy,
							onClick: () => {
								copyAssistixText(axId, ru ? "ID скопирован" : "ID copied");
							},
							children: segKids("id-card", ${JSON.stringify(cool.idCard)}, "ID")
						}, "copy-id"));
					}
					segItems.push((0, react_jsx_runtime.jsxs)("button", {
						type: "button",
						className: "beam-profile-seg",
						disabled: busy,
						onClick: () => {
							refreshAssistix();
						},
						children: segKids("reload", ${JSON.stringify(cool.reload)}, ru ? "Обновить" : "Refresh")
					}, "refresh"));
					rows.push((0, react_jsx_runtime.jsxs)("div", {
						className: "beam-profile-row beam-profile-row-stack",
						children: [rowCopy(ru ? "Данные" : "Details", ru ? "Скопировать или обновить сессию" : "Copy details or refresh session"), (0, react_jsx_runtime.jsx)("div", {
							className: "beam-profile-seg-group",
							role: "group",
							"aria-label": ru ? "Быстрые действия" : "Quick actions",
							children: segItems
						})]
					}, "details"));
					rows.push((0, react_jsx_runtime.jsxs)("div", {
						className: "beam-profile-row",
						children: [rowCopy(ru ? "Сессия" : "Session", ru ? "Войти другим аккаунтом ASSISTIX" : "Sign in with another ASSISTIX account"), (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "outline",
							className: btnClass,
							disabled: busy,
							onClick: () => {
								switchAssistixAccount();
							},
							children: pillKids("arrow-left-right", ${JSON.stringify(cool.switchAcc)}, ru ? "Сменить" : "Switch")
						})]
					}, "switch"));
					rows.push((0, react_jsx_runtime.jsxs)("div", {
						className: "beam-profile-row beam-profile-row-danger",
						children: [rowCopy(ru ? "Выйти" : "Sign out", ru ? "Завершить сессию на этом устройстве" : "End the session on this device"), (0, react_jsx_runtime.jsxs)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "outline",
							className: btnClass + " beam-profile-btn-danger",
							disabled: busy,
							onClick: () => {
								logoutAssistix();
							},
							children: pillKids("log-out", ${JSON.stringify(cool.logout)}, ru ? "Выйти" : "Sign out")
						})]
					}, "logout"));
					return (0, react_jsx_runtime.jsxs)("section", {
						className: AccountSection_module_css_default.section + " beam-profile-section",
						"aria-label": t("nav"),
						"data-beam-assistix-profile": "1",
						"${SIMPLE_MARKER}": "1",
						"data-beam-assistix-profile-actions": "v5",
						children: [
							(0, react_jsx_runtime.jsxs)("div", {
								className: AccountSection_module_css_default.card + " beam-profile-hero beam-profile-identity",
								children: [
									(0, react_jsx_runtime.jsx)("span", {
										className: AccountSection_module_css_default.avatar + " beam-profile-av",
										"data-avatar-status": axAvatar?.status,
										children: (0, react_jsx_runtime.jsx)(AccountAvatar, {
											avatar: axAvatar,
											avatarFailed
										})
									}),
									(0, react_jsx_runtime.jsxs)("div", {
										className: "beam-profile-identity-copy",
										children: [
											(0, react_jsx_runtime.jsx)("span", {
												className: AccountSection_module_css_default.name + " beam-profile-name",
												children: axName
											}),
											(0, react_jsx_runtime.jsx)("span", {
												className: AccountSection_module_css_default.status + " beam-profile-email",
												role: "status",
												children: axEmail || "ASSISTIX ID"
											}),
											(0, react_jsx_runtime.jsx)("span", {
												className: "beam-profile-chip " + (verified ? "beam-profile-ok" : "beam-profile-warn"),
												children: verifiedLabel
											})
										]
									}),
									assistixFlash ? (0, react_jsx_runtime.jsx)("span", {
										className: "beam-profile-flash",
										role: "status",
										children: assistixFlash
									}) : null
								]
							}),
							(0, react_jsx_runtime.jsx)("div", {
								className: "beam-profile-rows",
								children: rows
							})
						]
					});
				}
				return (0, react_jsx_runtime.jsx)("section", {
				className: AccountSection_module_css_default.signedOut,
				"aria-label": t("nav"),
				children: (0, react_jsx_runtime.jsxs)("div", {
					className: AccountSection_module_css_default.signedOutContent,
					children: [(0, react_jsx_runtime.jsxs)("div", {
						className: AccountSection_module_css_default.signedOutCopy,
						children: [(0, react_jsx_runtime.jsx)("span", {
							className: AccountSection_module_css_default.signedOutTitle,
							children: t("settingsSignedOutTitle")
						}), (0, react_jsx_runtime.jsx)("span", {
							className: AccountSection_module_css_default.signedOutDescription,
							role: "status",
							children: failed || streamFailed ? t("failed") : t("settingsSignedOutDescription")
						})]
					}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "primary",
						className: AccountSection_module_css_default.signInButton,
						disabled: busy,
						onClick: () => {
							openAssistixLogin();
						},
						children: t("signIn")
					})]
				})
			});
			}`;
}

/** Replace assistixSigned return with simplified hero panel; keep signed-out fallback. */
function upgradeAssistixPanelInPlace(s) {
  const start = s.indexOf("if (assistixSigned) {");
  if (start < 0) return null;
  // Find the matching closing brace for assistixSigned, then keep following signed-out return.
  let i = start + "if (assistixSigned) {".length;
  let depth = 1;
  let inStr = null;
  let escape = false;
  for (; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (escape) {
        escape = false;
        continue;
      }
      if (ch === "\\") {
        escape = true;
        continue;
      }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inStr = ch;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        i++; // include closing }
        break;
      }
    }
  }
  if (depth !== 0) return null;

  // buildAssistixPanel() returns full `if (!signedIn && !active) { if (assistixSigned) {...} return signedOut; }`
  // Extract only the inner `if (assistixSigned) { ... }` portion.
  const full = buildAssistixPanel();
  const innerStart = full.indexOf("if (assistixSigned) {");
  const afterInner = full.indexOf("\n\t\t\t\treturn (0, react_jsx_runtime.jsx)(\"section\", {");
  if (innerStart < 0 || afterInner < 0) return null;
  const richInner = full.slice(innerStart, afterInner).trimEnd();
  return s.slice(0, start) + richInner + s.slice(i);
}

function upgradeAssistixHookInPlace(s) {
  const start = s.indexOf(ACCOUNT_MARKER);
  if (start < 0) return null;
  const endMark = "/* beam-assistix-account-panel-end */";
  const end = s.indexOf(endMark, start);
  if (end < 0) return null;
  const hook = buildAssistixHook();
  // buildAssistixHook includes signedIn line + marker + end + release effect.
  // Replace only the marker..end block contents, keep surrounding signedIn / release effect.
  const hookStart = hook.indexOf(ACCOUNT_MARKER);
  const hookEnd = hook.indexOf(endMark) + endMark.length;
  const hookMid = hook.slice(hookStart, hookEnd);
  return s.slice(0, start) + hookMid + s.slice(end + endMark.length);
}

function hasDumpPanel(s) {
  return DUMP_MARKERS.some((m) => s.includes(m));
}

function hasProfileLimitsBlock(s) {
  return PROFILE_LIMITS_MARKERS.some((m) => s.includes(m));
}

function isSimpleProfile(s) {
  return (
    s.includes(ACCOUNT_MARKER) &&
    s.includes(SIMPLE_MARKER) &&
    s.includes('data-beam-assistix-profile-actions": "v5"') &&
    s.includes("beam-profile-identity") &&
    s.includes("beam-profile-rows") &&
    s.includes("beam-profile-row") &&
    s.includes("beam-profile-seg-group") &&
    s.includes("beam-profile-btn") &&
    s.includes('data-beam-cool": "1"') &&
    s.includes("switchAssistixAccount") &&
    s.includes("copyAssistixText") &&
    s.includes("refreshAssistix") &&
    !hasDumpPanel(s) &&
    !hasProfileLimitsBlock(s) &&
    !s.includes("beam-profile-tile") &&
    !s.includes("beam-profile-actions-grid") &&
    !s.includes("beam-profile-actions-list")
  );
}

function patchAccountSection(clientPath) {
  if (!fs.existsSync(clientPath)) return false;
  let s = fs.readFileSync(clientPath, "utf8");
  if (!s.includes("function AccountSection({")) {
    console.log("  no AccountSection", path.relative(ROOT, clientPath));
    return false;
  }

  if (isSimpleProfile(s)) {
    console.log("  account assistix simple already", path.relative(ROOT, clientPath));
    return true;
  }

  // Path A: Assistix panel already present (sparse/rich dump) → upgrade to simple hero
  if (s.includes(ACCOUNT_MARKER) && s.includes("if (assistixSigned)") && s.includes("data-beam-assistix-profile")) {
    const hooked = upgradeAssistixHookInPlace(s);
    if (!hooked) {
      console.log("  failed to upgrade assistix hook", path.relative(ROOT, clientPath));
      return false;
    }
    s = hooked;
    const paneled = upgradeAssistixPanelInPlace(s);
    if (!paneled) {
      console.log("  failed to upgrade assistix panel", path.relative(ROOT, clientPath));
      return false;
    }
    s = paneled;
    // Drop legacy rich marker if present
    s = s.replaceAll(`"${RICH_MARKER}": "1",`, "");
    if (!isSimpleProfile(s)) {
      console.log("  simple markers missing after in-place upgrade", path.relative(ROOT, clientPath));
      return false;
    }
    fs.writeFileSync(clientPath, s);
    console.log("  account assistix simple (upgrade)", path.relative(ROOT, clientPath));
    return true;
  }

  // Path B: virgin AccountSection — inject hook + wrap signed-out
  const hookNeedle = `const signedIn = state?.status === "credential-stored";
			(0, react.useEffect)(() => () => {
				releasePage.current?.();
				releasePage.current = void 0;
			}, []);`;

  if (!s.includes(hookNeedle)) {
    console.log("  signedIn hook missing", path.relative(ROOT, clientPath));
    return false;
  }
  s = s.replace(hookNeedle, buildAssistixHook());

  const signedOutStart = `if (!signedIn && !active) return (0, react_jsx_runtime.jsx)("section", {
				className: AccountSection_module_css_default.signedOut,
				"aria-label": t("nav"),
				children: (0, react_jsx_runtime.jsxs)("div", {
					className: AccountSection_module_css_default.signedOutContent,
					children: [(0, react_jsx_runtime.jsxs)("div", {
						className: AccountSection_module_css_default.signedOutCopy,
						children: [(0, react_jsx_runtime.jsx)("span", {
							className: AccountSection_module_css_default.signedOutTitle,
							children: t("settingsSignedOutTitle")
						}), (0, react_jsx_runtime.jsx)("span", {
							className: AccountSection_module_css_default.signedOutDescription,
							role: "status",
							children: failed || streamFailed ? t("failed") : t("settingsSignedOutDescription")
						})]
					}), (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
						variant: "primary",
						className: AccountSection_module_css_default.signInButton,
						disabled: busy || state === void 0,
						onClick: () => {
							run(start);
						},
						children: t("signIn")
					})]
				})
			});`;

  const assistixPanel = buildAssistixPanel();
  if (s.includes(signedOutStart)) {
    s = s.replace(signedOutStart, assistixPanel);
  } else {
    const loose =
      /if \(!signedIn && !active\) return \(0, react_jsx_runtime\.jsx\)\("section", \{\s*className: AccountSection_module_css_default\.signedOut,[\s\S]*?children: t\("signIn"\)\s*\}\)\s*\]\s*\}\)\s*\}\);/;
    if (loose.test(s)) s = s.replace(loose, assistixPanel);
    else {
      console.log("  failed to replace signed-out block", path.relative(ROOT, clientPath));
      return false;
    }
  }

  if (!isSimpleProfile(s)) {
    console.log("  simple panel markers missing after patch", path.relative(ROOT, clientPath));
    return false;
  }

  fs.writeFileSync(clientPath, s);
  console.log("  account assistix simple panel", path.relative(ROOT, clientPath));
  return true;
}

function patchDynamicTitle(generalPath) {
  if (!fs.existsSync(generalPath)) return false;
  let s = fs.readFileSync(generalPath, "utf8");

  if (s.includes(TITLE_MARKER)) {
    console.log("  dynamic title already", path.relative(ROOT, generalPath));
    return true;
  }

  const re =
    /children: renderSlot\("settings\.header", \{\}\)\r?\n(\t+)\}\),/;
  if (!re.test(s)) {
    console.log("  navTitle children missing", path.relative(ROOT, generalPath));
    return false;
  }

  s = s.replace(
    re,
    `children: (() => {\r\n$1\t${TITLE_MARKER}\r\n$1\tconst activeRow = rows.find((r) => r.id === active);\r\n$1\tif (active && active !== "general" && activeRow?.label) return activeRow.label;\r\n$1\treturn renderSlot("settings.header", {});\r\n$1})()\r\n$1}),`
  );

  if (!s.includes("data-beam-settings-title")) {
    s = s.replace(
      /("data-modal-autofocus": active === void 0 \? "" : void 0,\r?\n)(\t+)(children: \(\(\) => \{)/,
      `$1$2"data-beam-settings-title": active || "general",\r\n$2$3`
    );
  }

  fs.writeFileSync(generalPath, s);
  console.log("  dynamic title", path.relative(ROOT, generalPath));
  return true;
}

function patchHtml(htmlPath) {
  if (!fs.existsSync(htmlPath)) return false;
  let html = fs.readFileSync(htmlPath, "utf8");
  let changed = false;

  if (!html.includes(HTML_STATUS_MARKER)) {
    const needle = "    try {\n      const r = await fetch(BRIDGE + \"/assistix/status\");\n      lastData = await r.json();\n    } catch {\n      lastData = { signedIn: false, user: null, quotas: {} };\n    }";
    if (html.includes(needle)) {
      html = html.replace(
        needle,
        needle +
          `\n    ${HTML_STATUS_MARKER}\n    try {\n      window.__beamAssistixStatus = lastData;\n      window.dispatchEvent(new CustomEvent("beam:assistix-updated"));\n    } catch {}\n    try {\n      window.__beamRefreshAssistix = (opts) => refresh(opts || { force: true });\n    } catch {}`
      );
      changed = true;
    } else {
      const alt = "lastData = await r.json();\n    } catch {\n      lastData = { signedIn: false, user: null, quotas: {} };\n    }";
      if (html.includes(alt) && !html.includes("__beamAssistixStatus")) {
        html = html.replace(
          alt,
          alt +
            `\n    ${HTML_STATUS_MARKER}\n    try {\n      window.__beamAssistixStatus = lastData;\n      window.dispatchEvent(new CustomEvent("beam:assistix-updated"));\n    } catch {}\n    try {\n      window.__beamRefreshAssistix = (opts) => refresh(opts || { force: true });\n    } catch {}`
        );
        changed = true;
      } else {
        console.log("  status publish hook missing", path.relative(ROOT, htmlPath));
      }
    }
  }

  if (!html.includes(HTML_LOGIN_MARKER)) {
    const bindHook = `  if (!window.__beamOpenSettingsBound) {
    window.__beamOpenSettingsBound = true;
    window.addEventListener("beam:open-settings", (ev) => {
      try { openAppSettings(ev?.detail?.section || "general"); } catch {}
    });
  }`;
    if (html.includes(bindHook)) {
      html = html.replace(
        bindHook,
        bindHook +
          `\n\n  ${HTML_LOGIN_MARKER}\n  if (!window.__beamAssistixLoginBound) {\n    window.__beamAssistixLoginBound = true;\n    window.addEventListener("beam:assistix-login", () => {\n      try {\n        const closeBtn = document.querySelector('[data-shortcut-modal="settings"] button[class*="close"], [data-shortcut-modal="settings"] [class*="Close"]');\n        closeBtn?.click();\n      } catch {}\n      passwordErr = "";\n      ensureAuthGate(lastData || { signedIn: false }, { force: false });\n      try { document.getElementById("beam-auth-gate")?.querySelector('[name="email"]')?.focus(); } catch {}\n    });\n  }`
      );
      changed = true;
    } else if (!html.includes("__beamAssistixLoginBound")) {
      const marker = "  refresh({ force: true });";
      const idx = html.lastIndexOf(marker);
      if (idx > 0) {
        html =
          html.slice(0, idx) +
          `  ${HTML_LOGIN_MARKER}\n  if (!window.__beamAssistixLoginBound) {\n    window.__beamAssistixLoginBound = true;\n    window.addEventListener("beam:assistix-login", () => {\n      try {\n        const closeBtn = document.querySelector('[data-shortcut-modal="settings"] button[class*="close"]');\n        closeBtn?.click();\n      } catch {}\n      passwordErr = "";\n      ensureAuthGate(lastData || { signedIn: false }, { force: false });\n      try { document.getElementById("beam-auth-gate")?.querySelector('[name="email"]')?.focus(); } catch {}\n    });\n  }\n\n` +
          html.slice(idx);
        changed = true;
      }
    }
  }

  if (changed) fs.writeFileSync(htmlPath, html);
  console.log("  html", path.relative(ROOT, htmlPath), changed);
  return true;
}

function upsertProfileCss(overridePath) {
  if (!fs.existsSync(overridePath)) return false;
  const block = `${PROFILE_CSS_MARKER}
[data-beam-assistix-profile] .beam-profile-section {
  gap: 14px;
}
[data-beam-assistix-profile] .beam-profile-hero,
[data-beam-assistix-profile] .beam-profile-identity {
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  gap: 16px;
  text-align: left;
  padding: 20px 18px;
  border-radius: 18px;
}
[data-beam-assistix-profile] .beam-profile-av,
[data-beam-assistix-profile] .beam-profile-hero ._6qcDqa_avatar {
  width: 88px !important;
  height: 88px !important;
  border-radius: 28px !important;
  overflow: hidden;
  flex: none;
}
[data-beam-assistix-profile] .beam-profile-av img,
[data-beam-assistix-profile] .beam-profile-hero ._6qcDqa_avatar img,
[data-beam-assistix-profile] .beam-profile-av svg,
[data-beam-assistix-profile] .beam-profile-hero ._6qcDqa_avatar svg {
  width: 100% !important;
  height: 100% !important;
  object-fit: cover;
  border-radius: inherit;
}
[data-beam-assistix-profile] .beam-profile-identity-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-width: 0;
  flex: 1;
}
[data-beam-assistix-profile] .beam-profile-name,
[data-beam-assistix-profile] .beam-profile-hero ._6qcDqa_name {
  font-size: 20px;
  font-weight: 650;
  line-height: 28px;
  letter-spacing: -0.01em;
}
[data-beam-assistix-profile] .beam-profile-email,
[data-beam-assistix-profile] .beam-profile-hero ._6qcDqa_status {
  font-size: 13px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, var(--beam-muted));
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-beam-assistix-profile] .beam-profile-chip {
  display: inline-flex;
  align-items: center;
  margin-top: 4px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  line-height: 16px;
  letter-spacing: 0.01em;
  background: rgba(94, 234, 212, 0.12);
  border: 1px solid rgba(94, 234, 212, 0.28);
}
[data-beam-assistix-profile] .beam-profile-ok {
  color: #5eead4;
}
[data-beam-assistix-profile] .beam-profile-warn {
  color: #fbbf24;
  background: rgba(251, 191, 36, 0.1);
  border-color: rgba(251, 191, 36, 0.28);
}
[data-beam-assistix-profile] .beam-profile-flash {
  margin-left: auto;
  color: #5eead4;
  font-size: 12px;
  font-weight: 500;
  line-height: 16px;
  align-self: flex-start;
}
/* Settings-like rows (title+desc left / control right) */
[data-beam-assistix-profile] .beam-profile-rows {
  display: flex;
  flex-direction: column;
  width: 100%;
}
[data-beam-assistix-profile] .beam-profile-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 16px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, rgba(148, 163, 184, 0.18));
}
[data-beam-assistix-profile] .beam-profile-row:last-child {
  border-bottom: 0;
}
[data-beam-assistix-profile] .beam-profile-row-stack {
  align-items: flex-start;
  flex-direction: column;
  gap: 12px;
}
[data-beam-assistix-profile] .beam-profile-row-copy {
  min-width: 0;
  flex: 1;
}
[data-beam-assistix-profile] .beam-profile-row-title {
  font-size: 14px;
  line-height: 20px;
  color: var(--dsw-alias-label-primary);
}
[data-beam-assistix-profile] .beam-profile-row-desc {
  margin-top: 4px;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary, var(--dsw-alias-label-tertiary));
}
[data-beam-assistix-profile] .beam-profile-btn {
  flex: none;
  gap: 8px;
  white-space: nowrap;
}
[data-beam-assistix-profile] a.beam-profile-btn {
  display: inline-flex;
  text-decoration: none;
}
[data-beam-assistix-profile] .beam-profile-btn-ico {
  width: 16px !important;
  height: 16px !important;
  flex: none;
}
[data-beam-assistix-profile] .beam-profile-btn-danger {
  color: #fecaca !important;
  border-color: rgba(239, 68, 68, 0.28) !important;
}
[data-beam-assistix-profile] .beam-profile-btn-warn {
  color: #fbbf24 !important;
  border-color: rgba(251, 191, 36, 0.28) !important;
}
/* Appearance-like segmented group */
[data-beam-assistix-profile] .beam-profile-seg-group {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
  width: 100%;
}
[data-beam-assistix-profile] .beam-profile-seg {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 64px;
  padding: 10px 8px;
  box-sizing: border-box;
  border-radius: var(--dsw-radius-md, 12px);
  border: 0.5px solid var(--dsw-alias-border-l3, rgba(148, 163, 184, 0.22));
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  cursor: pointer;
}
[data-beam-assistix-profile] .beam-profile-seg:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
[data-beam-assistix-profile] .beam-profile-seg:disabled {
  opacity: 0.55;
  cursor: default;
}
[data-beam-assistix-profile] .beam-profile-seg-label {
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
}
[data-beam-assistix-profile] .beam-profile-row-danger .beam-profile-row-title {
  color: #fecaca;
}
@media (max-width: 560px) {
  [data-beam-assistix-profile] .beam-profile-row:not(.beam-profile-row-stack) {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }
  [data-beam-assistix-profile] .beam-profile-seg-group {
    grid-template-columns: 1fr 1fr;
  }
}
`;

  let css = fs.readFileSync(overridePath, "utf8");
  // Remove legacy dense block and any prior simple block
  for (const mark of [PROFILE_CSS_MARKER_LEGACY, PROFILE_CSS_MARKER]) {
    while (css.includes(mark)) {
      const start = css.indexOf(mark);
      const next = css.indexOf("\n/* =====", start + mark.length);
      css = css.slice(0, start) + (next > start ? css.slice(next).replace(/^\n+/, "") : "");
    }
  }
  css = css.trimEnd() + "\n\n" + block + "\n";
  fs.writeFileSync(overridePath, css);
  return true;
}

let ok = 0;
for (const tree of TREES) {
  console.log("→", path.relative(ROOT, tree));
  const a = patchAccountSection(path.join(tree, "beam-client-ui-settings-account/lib/client.js"));
  const g = patchDynamicTitle(path.join(tree, "beam-client-ui-settings-general/lib/client.js"));
  if (a && g) ok++;
}

for (const web of WEBS) {
  console.log("→ web", path.relative(ROOT, web));
  patchHtml(path.join(web, "index.html"));
  const cssCandidates = [
    path.join(web, "assets/beam-override.css"),
    path.join(web, "beam-override.css"),
  ];
  for (const cssPath of cssCandidates) {
    if (!fs.existsSync(cssPath)) continue;
    upsertProfileCss(cssPath);
    console.log("  profile css", path.relative(ROOT, cssPath));
  }
  // Bust CSS cache when index references override
  const htmlPath = path.join(web, "index.html");
  if (fs.existsSync(htmlPath)) {
    let html = fs.readFileSync(htmlPath, "utf8");
    const next = html.replace(
      /href="(\.\/)?assets\/beam-override\.css(?:\?[^"]*)?"/g,
      'href="./assets/beam-override.css?v=profile-actions-v5"'
    );
    if (next !== html) {
      fs.writeFileSync(htmlPath, next);
      console.log("  css cache bust", path.relative(ROOT, htmlPath));
    }
  }
}

if (ok < 1) {
  console.error("Failed to patch settings auth/title");
  process.exit(1);
}
console.log("Done. trees=", ok);
